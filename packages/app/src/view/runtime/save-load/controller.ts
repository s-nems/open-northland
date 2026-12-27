import { MapChangedSinceSave } from '@open-northland/client-shell/runtime/save-load/map-rules';
import type { SaveSlotInfo, SaveStore } from '@open-northland/client-shell/runtime/save-load/store';
import type { MapText } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import type { ExportSaveOptions, SaveGame } from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/index';
import {
  isGzipSave,
  type SaveBytes,
  type SaveFile,
  saveFileOf,
} from '@open-northland/world/session/save-files/codec';
import type { WorldExit } from '../world/exit.js';
import { answerWithin } from './answer-within.js';
import { evaluateSaveFile, type SaveRejection } from './evaluate.js';
import { browserSaveDownload, type PickedSaveFile, pickedSaveOf } from './file-access.js';
import { displayNameOf } from './list-model.js';
import { relaunchSearch } from './relaunch.js';
import type { SavedView } from './view-state.js';
import { worldTokenOf } from './world-names.js';

/** How long a way out waits for the running world's save, which a stalled sim never delivers. A guess
 *  well above what a large world takes: giving up early would refuse a sound game its reload. */
export const LEAVING_CAPTURE_LIMIT_MS = 10_000;

export type SaveOutcome = { kind: 'saved' } | { kind: 'failed' };
/** A save of the running game, refused while the world holds back events a save would lose. */
export type GameSaveOutcome = SaveOutcome | { kind: 'refused' };

export type LoadOutcome =
  | { kind: 'loading' }
  | { kind: 'cancelled' }
  | { kind: 'rejected'; reason: SaveRejection | 'storage' | 'missing' };

export interface SaveLoadDeps {
  readonly host: Pick<SessionHost, 'mapFingerprint' | 'content' | 'exportSave'>;
  /** The session's capture, with its accepted future input; absent, the host exports the world alone. */
  readonly captureSave?: (options: ExportSaveOptions) => SaveGame | Promise<SaveGame>;
  /** The same capture as file bytes, produced where the sim runs; preferred over `captureSave`. */
  readonly captureSaveFile?: (options: ExportSaveOptions) => Promise<SaveFile>;
  readonly parent?: SaveGame;
  /** Hand the page to the entry that boots `save`'s own session, staging `bytes` for it. */
  readonly loadOtherWorld: (save: SaveGame, bytes: SaveBytes) => Promise<void>;
  /** The entry's world identity, exported as the save header's `mapId`; a load of another relaunches. */
  readonly worldToken: string | null;
  /** The sub-map of that map the entry plays, exported as the header's `subMapId`; null for its main map. */
  readonly subMapId: string | null;
  /** The rules fingerprint of the map the world was built from, exported as the header's
   *  `mapRulesFingerprint`; null for a world with none. */
  readonly mapRulesFingerprint: string | null;
  /** That sub-map's title, kept in its slots for the list to name them by; absent for a main map. */
  readonly worldTitle?: MapText;
  /** The entry-selecting URL search, exported as the header's `entry` relaunch token. */
  readonly entrySearch: string | null;
  readonly setPaused: (paused: boolean) => void;
  readonly isPaused: () => boolean;
  /** The world's exits, which a load is one of. */
  readonly exit: WorldExit;
  /** Restart the page into the staged save; nothing after it runs in the surviving flow. */
  readonly reload: () => void;
  /** Stage save bytes for the reloaded boot, which resumes the world running when `resume` is set. */
  readonly stagePending: (bytes: SaveBytes, resume?: boolean) => Promise<void>;
  readonly pickFile: () => Promise<PickedSaveFile | null>;
  /** Hand save bytes to the user as a file download. */
  readonly downloadSave: (fileName: string, bytes: SaveBytes) => void;
  readonly store: SaveStore;
  readonly sessionMetadata?: () => unknown;
  /** The client's view state for the header; absent or null, the save records none. */
  readonly viewState?: () => SavedView | null;
  /** The client's presentation memory kept beside the sections; absent or null, the save records none. */
  readonly presentation?: () => string | null;
  /** The running world's seed, which names its playthrough; null when the entry does not know it. */
  readonly worldSeed?: number | null;
  /** A small picture of the world for the save list; absent or null, the save lists without one. */
  readonly captureThumbnail?: () => Promise<Blob | null>;
  /** True while the running world holds back events no save keeps, such as what waits for a film. */
  readonly holdsBack?: () => boolean;
}

export interface SaveLoadSession {
  /** The world's saves are listed, matched and autosaved under, as `worldTokenOf` names it. */
  readonly worldToken: string | null;
  /** With `worldToken`, the running playthrough (`SaveSlotInfo.seed`). */
  readonly worldSeed: number | null;
  /** The running sub-map's title (`SaveSlotInfo.worldTitle`). */
  readonly worldTitle: MapText | null;
  listSaves(): Promise<SaveSlotInfo[]>;
  /** Write the running game into the named slot, overwriting a same-named save. */
  saveGame(name: string): Promise<GameSaveOutcome>;
  /** Leave the running game for this page's next boot to pick up where it stands; no slot is written.
   *  Rejects while another way out is under way, and when the game cannot be staged or does not answer. */
  stageForReload(): Promise<void>;
  loadSave(id: string): Promise<LoadOutcome>;
  loadFromFile(): Promise<LoadOutcome>;
  /** Hand a stored save back out as a file download. */
  exportSave(id: string): Promise<SaveOutcome>;
  deleteSave(id: string): Promise<void>;
  /** Pause for the open system menu, remembering the player's own pause state, or `priorPaused` where
   *  a handover stop already paused a running game. */
  forcePause(priorPaused?: boolean): void;
  /** Lift a forced pause, for menu-close paths where a browser never reports dialog dismissal. */
  releaseForcedPause(): void;
}

/**
 * The system menu's save and load flows. The pause belongs to the open menu, not the flows: the menu
 * forces it while visible and releases it on close, so a rejected or cancelled flow leaves the
 * running game exactly as it stood. A staged load reboots the page, where the restored session opens
 * paused on its own.
 */
export function saveLoadSession(deps: SaveLoadDeps): SaveLoadSession {
  const { host, subMapId, mapRulesFingerprint } = deps;
  const worldToken = worldTokenOf({ mapId: deps.worldToken, subMapId });
  let forced: { priorPaused: boolean } | null = null;
  const forcePause = (priorPaused = deps.isPaused()): void => {
    if (forced !== null) return;
    forced = { priorPaused };
    deps.setPaused(true);
  };
  const releaseForcedPause = (): void => {
    if (forced === null) return;
    deps.setPaused(forced.priorPaused);
    forced = null;
  };

  const captureRunning = async (): Promise<SaveFile> => {
    const options: ExportSaveOptions = {
      savedAt: Date.now(),
      ...(deps.sessionMetadata === undefined ? {} : { session: deps.sessionMetadata() }),
      ...(deps.viewState === undefined ? {} : { view: deps.viewState() }),
      ...(deps.presentation === undefined ? {} : { presentation: deps.presentation() }),
      ...(deps.parent !== undefined ? { parent: deps.parent } : {}),
      ...(deps.worldToken !== null ? { mapId: deps.worldToken } : {}),
      ...(subMapId !== null ? { subMapId } : {}),
      ...(mapRulesFingerprint !== null ? { mapRulesFingerprint } : {}),
      ...(deps.entrySearch !== null ? { entry: deps.entrySearch } : {}),
    };
    if (deps.captureSaveFile !== undefined) return deps.captureSaveFile(options);
    const capture = deps.captureSave ?? ((opts: ExportSaveOptions) => host.exportSave(opts));
    return saveFileOf(await capture(options));
  };

  const runLoad = async (pick: () => Promise<PickedSaveFile | null>): Promise<LoadOutcome> => {
    let picked: PickedSaveFile | null;
    try {
      picked = await pick();
    } catch (err) {
      // The player only ever sees the rejection reason, so the cause has to reach the log here.
      diag.warn('save', `reading the save to load failed: ${String(err)}`);
      return { kind: 'rejected', reason: 'corrupt' };
    }
    if (picked === null) return { kind: 'cancelled' };
    const evaluated = evaluateSaveFile(picked.contents, {
      worldToken,
      mapRulesFingerprint,
      mapFingerprint: host.mapFingerprint ?? null,
      irVersion: host.content.manifest.version,
    });
    if (!evaluated.ok) return { kind: 'rejected', reason: evaluated.reason };
    // Another world's save, or this map's played under another session (another seat or
    // civilization), relaunches through its own entry: the running search would assemble this world.
    const relaunch = relaunchSearch(evaluated.save.header);
    const elsewhere =
      worldTokenOf(evaluated.save.header) !== worldToken ||
      (relaunch !== null && relaunch !== deps.entrySearch);
    const leaving = deps.exit.leave(
      () => undefined,
      async () => {
        if (elsewhere) {
          await deps.loadOtherWorld(evaluated.save, picked.raw);
          return;
        }
        await deps.stagePending(picked.raw);
        deps.reload();
      },
    );
    if (leaving === null) return { kind: 'cancelled' };
    try {
      await leaving;
      return { kind: 'loading' };
    } catch (err) {
      diag.warn('save', `the save could not be handed over: ${String(err)}`);
      if (!elsewhere) return { kind: 'rejected', reason: 'storage' };
      return { kind: 'rejected', reason: err instanceof MapChangedSinceSave ? 'mapChanged' : 'wrongMap' };
    }
  };

  /** A picture is a nicety: failing to take one never fails the save. */
  const captureThumbnail = async (): Promise<Blob | null> => {
    if (deps.captureThumbnail === undefined) return null;
    try {
      return await deps.captureThumbnail();
    } catch (err) {
      diag.warn('save', `save thumbnail failed: ${String(err)}`);
      return null;
    }
  };

  return {
    worldToken,
    worldSeed: deps.worldSeed ?? null,
    worldTitle: deps.worldTitle ?? null,

    listSaves: () => deps.store.list(),

    async saveGame(name: string): Promise<GameSaveOutcome> {
      if (deps.holdsBack?.() === true) return { kind: 'refused' };
      try {
        // The world first: a shared clock may advance while the picture is taken.
        const file = await captureRunning();
        const thumbnail = await captureThumbnail();
        await deps.store.write(name, file.bytes, {
          mapId: worldToken,
          worldTitle: deps.worldTitle ?? null,
          tick: file.header.tick,
          entry: deps.entrySearch,
          savedAt: file.header.savedAt,
          seed: file.header.seed,
          thumbnail,
          writtenBy: { formatVersion: file.header.formatVersion, irVersion: file.header.irVersion },
        });
        return { kind: 'saved' };
      } catch (err) {
        diag.warn('save', `writing slot ${JSON.stringify(name)} failed: ${String(err)}`);
        return { kind: 'failed' };
      }
    },

    async loadSave(id: string): Promise<LoadOutcome> {
      let bytes: SaveBytes | null;
      try {
        bytes = await deps.store.read(id);
      } catch (err) {
        // A store that threw still holds the slot: saying it is gone would invite deleting a live save.
        diag.warn('save', `reading slot ${JSON.stringify(id)} failed: ${String(err)}`);
        return { kind: 'rejected', reason: 'storage' };
      }
      if (bytes === null) return { kind: 'rejected', reason: 'missing' };
      const stored = bytes;
      return runLoad(() => pickedSaveOf(id, stored));
    },

    loadFromFile: () => runLoad(deps.pickFile),

    async exportSave(id: string): Promise<SaveOutcome> {
      try {
        const bytes = await deps.store.read(id);
        if (bytes === null) return { kind: 'failed' };
        deps.downloadSave(exportFileName(id, bytes), bytes);
        return { kind: 'saved' };
      } catch (err) {
        diag.warn('save', `exporting slot ${JSON.stringify(id)} failed: ${String(err)}`);
        return { kind: 'failed' };
      }
    },

    async stageForReload(): Promise<void> {
      // An open menu's pause is not the player's: the game resumes as it stood under the menu.
      const running = forced === null ? !deps.isPaused() : !forced.priorPaused;
      const leaving = deps.exit.leave(
        () => undefined,
        async () => {
          const { bytes } = await answerWithin(captureRunning(), LEAVING_CAPTURE_LIMIT_MS);
          await deps.stagePending(bytes, running);
        },
      );
      if (leaving === null) throw new Error('the world is already being left');
      await leaving;
    },

    deleteSave: (id) => deps.store.remove(id),

    forcePause,
    releaseForcedPause,
  };
}

/** Suffix the exported file for the payload it actually carries; a slot name is whatever the player typed. */
function exportFileName(id: string, bytes: SaveBytes): string {
  return `${displayNameOf(id)}${isGzipSave(bytes) ? '.json.gz' : '.json'}`;
}

/** The menu screen's backup path over a stored slot: download the slot's bytes under its display name. */
export async function downloadStoredSave(store: SaveStore, id: string): Promise<'downloaded' | 'missing'> {
  const bytes = await store.read(id);
  if (bytes === null) return 'missing';
  browserSaveDownload(exportFileName(id, bytes), bytes);
  return 'downloaded';
}
