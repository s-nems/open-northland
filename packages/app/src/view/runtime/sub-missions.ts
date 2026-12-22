import {
  editorReturnOf,
  withEditorReturn,
  withoutEditorReturn,
} from '@open-northland/client-shell/address/editor-address';
import type { EnterEntry, SwapEntry } from '@open-northland/client-shell/runtime/entry-exit';
import { MapChangedSinceSave } from '@open-northland/client-shell/runtime/save-load/map-rules';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { formatSearch } from '@open-northland/platform/url-params';
import {
  type ExportSaveOptions,
  parseSaveGame,
  type SaveGame,
  type SimEvent,
  type SubMissionTransition,
  serializeSaveGame,
} from '@open-northland/sim';
import { replaySearch } from '@open-northland/world/game/match/session-url';
import type { SessionHost } from '@open-northland/world/session/index';
import { compressSaveText, type SaveBytes } from '@open-northland/world/session/save-files/codec';
import type { ReplayOffer } from '../../hud/dom/match-result.js';
import { openSubMissionWindow } from '../../hud/dom/sub-mission-window.js';
import { answerWithin } from './save-load/answer-within.js';
import { LEAVING_CAPTURE_LIMIT_MS } from './save-load/controller.js';
import { clearPendingLoad, storePendingLoad } from './save-load/pending-store.js';
import { relaunchSearch } from './save-load/relaunch.js';
import type { SavedView } from './save-load/view-state.js';
import type { WorldExit } from './world/exit.js';

/** The search a replay leaves for, its start staged; `restage` stages that start again. */
interface ReplayStart {
  readonly search: string;
  readonly restage?: () => Promise<void>;
}

export interface ReplayPlan {
  readonly scope: ReplayOffer['scope'];
  /** Stages the replay's start. Read when the player asks, since the settings page rewrites `params`
   *  in play. */
  readonly prepare: () => Promise<ReplayStart>;
}

/** The sub-mission this page plays as it starts, its parent kept as the entry froze it. */
export type RestartSubMission = () => Promise<SaveGame>;

/**
 * What a replay of the page `params` launched starts: this map under a new seed, or from a
 * sub-mission, whose own entry would boot without the parent save, that sub-mission staged afresh
 * by `restart`. Null when a sub-mission has no `restart`.
 */
export function replayPlan(
  params: URLSearchParams,
  parent: SaveGame | undefined,
  restart: RestartSubMission | undefined,
): ReplayPlan | null {
  if (parent === undefined)
    return { scope: 'thisMap', prepare: async () => ({ search: replaySearch(params) }) };
  if (restart === undefined) return null;
  return {
    scope: 'subMission',
    prepare: async () => {
      const target = await restart();
      const search = relaunchSearch(target.header);
      if (search === null) throw new Error('Sub-mission has no map identity');
      const bytes = await compressSaveText(serializeSaveGame(target));
      const restage = (): Promise<void> => storePendingLoad(bytes, true);
      await restage();
      return { search: formatSearch(keepingWayBack(new URLSearchParams(search), params)), restage };
    },
  };
}

/** Stage `plan` and leave for it, staying in this world with a warning when its start fails. */
export function startReplay(plan: ReplayPlan, exit: WorldExit, enter: EnterEntry): void {
  exit
    .leave(
      () =>
        plan.prepare().catch(async (err: unknown) => {
          await clearPendingLoad().catch(() => undefined);
          throw err;
        }),
      async ({ search, restage }) => enter(search, restage),
    )
    ?.catch((err: unknown) => diag.warn('missions', `replay failed: ${String(err)}`));
}

/** The entry a save of the page `params` records: a save keeps no way back to the editor, so a later
 *  session it loads in is an ordinary one. */
export function savedEntry(params: URLSearchParams): string {
  return `?${withoutEditorReturn(params)}`;
}

/** `target`, the search of another map of the match or of its replay: the match goes on there, and so
 *  does the way back to the editor the page `params` carry. */
export function keepingWayBack(target: URLSearchParams, params: URLSearchParams): URLSearchParams {
  const back = editorReturnOf(params);
  return back === null ? target : withEditorReturn(target, back);
}

export type PrepareSubMission = (transition: SubMissionTransition, current: SaveGame) => Promise<SaveGame>;

export interface SubMissionDeps {
  readonly host: Pick<SessionHost, 'exportSave'>;
  /** The HUD scale the handover note is drawn at. */
  readonly hudScale: () => number;
  readonly captureSave?: (options: ExportSaveOptions) => SaveGame | Promise<SaveGame>;
  /** The view the parent save keeps, so the player's groups return with them. */
  readonly viewState?: () => SavedView | null;
  /** The presentation memory the parent save keeps, so the fog's memory returns with the groups. */
  readonly presentation?: () => string | null;
  /** The world's ways out, a handover being one: each side of it is its own replay. */
  readonly exit: WorldExit;
  readonly worldToken: string | null;
  /** The sub-map of the `worldToken` map the world plays; null for its main map. */
  readonly subMapId: string | null;
  /** The rules fingerprint of the map the world was built from; null for a world with none. */
  readonly mapRulesFingerprint: string | null;
  readonly params: URLSearchParams;
  readonly parent?: SaveGame;
  readonly prepare?: PrepareSubMission;
  readonly pause: () => void;
  readonly resume: () => void;
  readonly teardown: () => void;
  readonly swap: SwapEntry;
  /** Ends the mission as the end of its script does, for an end with no parent save to return to,
   *  as a sub-map opened by its own link has. */
  readonly finish: () => void;
}

/** The world a handover leads to: its staged save and the search that boots it. */
interface Handover {
  readonly search: string;
  readonly bytes: SaveBytes;
}

export function createSubMissions(deps: SubMissionDeps): {
  onEvents(events: readonly SimEvent[]): boolean;
  isPending(): boolean;
} {
  let busy = false;
  /** The handover this world already gave way to, which it can prepare no second time. */
  let gone: Handover | null = null;
  const prepare = async (transition: SubMissionTransition): Promise<Handover> => {
    if (deps.prepare === undefined || deps.worldToken === null)
      throw new Error('This world cannot load sub-missions');
    const capture = deps.captureSave ?? ((options: ExportSaveOptions) => deps.host.exportSave(options));
    const captured = capture({
      mapId: deps.worldToken,
      ...(deps.subMapId === null ? {} : { subMapId: deps.subMapId }),
      ...(deps.mapRulesFingerprint === null ? {} : { mapRulesFingerprint: deps.mapRulesFingerprint }),
      entry: savedEntry(deps.params),
      ...(deps.viewState !== undefined ? { view: deps.viewState() } : {}),
      ...(deps.presentation !== undefined ? { presentation: deps.presentation() } : {}),
      ...(deps.parent !== undefined ? { parent: deps.parent } : {}),
    });
    const current = await answerWithin(captured, LEAVING_CAPTURE_LIMIT_MS);
    const target = parseSaveGame(await deps.prepare(transition, current));
    const search = relaunchSearch(target.header);
    if (search === null) throw new Error('Sub-mission has no map identity');
    return {
      search: formatSearch(keepingWayBack(new URLSearchParams(search), deps.params)),
      bytes: await compressSaveText(serializeSaveGame(target)),
    };
  };
  const handOver = async (handover: Handover): Promise<void> => {
    try {
      await storePendingLoad(handover.bytes, true);
      await deps.swap(handover.search, () => {
        gone = handover;
        deps.teardown();
      });
    } catch (err) {
      await clearPendingLoad().catch(() => undefined);
      throw err;
    }
  };
  const attempt = (transition: SubMissionTransition): void => {
    const leaving = gone === null ? deps.exit.leave(() => prepare(transition), handOver) : handOver(gone);
    if (leaving === null) {
      deps.exit.onFree(() => attempt(transition));
      return;
    }
    const dialog = openSubMissionWindow(deps.hudScale(), transition.kind);
    leaving.then(
      () => dialog.dispose(),
      (err: unknown) => {
        diag.warn('missions', `mission ${transition.mission}: sub-mission transition failed: ${String(err)}`);
        const stay =
          gone !== null
            ? undefined
            : () => {
                busy = false;
                deps.resume();
              };
        // A retry cannot return to a map changed since its save was taken.
        if (err instanceof MapChangedSinceSave && stay !== undefined)
          dialog.refused(messages().hud.loadErrors.mapChanged, stay);
        else dialog.failed(() => attempt(transition), stay);
      },
    );
  };
  const onEvents = (events: readonly SimEvent[]): boolean => {
    const event = events.find((event) => event.kind === 'missionSubMission');
    if (event === undefined) return false;
    if (busy) return true;
    busy = true;
    if (event.transition.kind === 'end' && deps.parent === undefined) {
      deps.finish();
      return true;
    }
    deps.pause();
    // Let the frame finish reading its renderer before the handover disposes it.
    queueMicrotask(() => attempt(event.transition));
    return true;
  };
  return { onEvents, isPending: () => busy };
}
