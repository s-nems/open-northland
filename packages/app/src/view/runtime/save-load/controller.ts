import type { ExitLatch } from '@open-northland/client-shell/runtime/entry-exit';
import { MapChangedSinceSave } from '@open-northland/client-shell/runtime/save-load/map-rules';
import type { SaveSlotInfo, SaveStore } from '@open-northland/client-shell/runtime/save-load/store';
import { contentLobbyFingerprint } from '@open-northland/content/lobby-identity';
import type { MapText } from '@open-northland/data';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { diag } from '@open-northland/platform/log';
import type { ExportSaveOptions, SaveGame } from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/index';
import {
  isGzipSave,
  type SaveBytes,
  type SaveFile,
  saveFileOf,
} from '@open-northland/world/session/save-files/codec';
import type {
  ReplayCaptureFile,
  ReplayCaptureOptions,
} from '@open-northland/world/session/save-files/replay';
import { replaySlotKeyOf, replaySlotNameOf } from '@open-northland/world/session/save-files/replay';
import { evaluateSaveFile, type SaveRejection } from './evaluate.js';
import { browserSaveDownload, type PickedSaveFile, pickedSaveOf } from './file-access.js';
import { displayNameOf } from './list-model.js';
import { relaunchSearch } from './relaunch.js';
import type { ReplayStore } from './replay-store.js';
import type { SavedView } from './view-state.js';
import { worldTokenOf } from './world-names.js';

/** How long leaving a world waits for its recording before it leaves without it. */
const REPLAY_ON_LEAVE_TIMEOUT_MS = 3000;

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
  /** The session's replay capture, produced where the sim runs; absent, the session keeps no replay. */
  readonly captureReplayFile?: (options: ReplayCaptureOptions) => Promise<ReplayCaptureFile | null>;
  /** The replay list the capture writes into; absent, nothing records a replay. */
  readonly replayStore?: ReplayStore;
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
  readonly exit: ExitLatch;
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
  /** When the running session began, which keys and names its replay slot; absent, the first capture
   *  stamps it, and the stamp holds for every later capture of the session. */
  readonly sessionStartedAt?: number;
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
  /** Whether the session's replay can be captured, so the save window offers it. */
  readonly canSaveReplay: boolean;
  listSaves(): Promise<SaveSlotInfo[]>;
  /** Write the running game into the named slot, overwriting a same-named save. */
  saveGame(name: string): Promise<GameSaveOutcome>;
  /** Record the running session's replay into the replay store, under its auto name. */
  saveReplay(): Promise<SaveOutcome>;
  /** Record the session as its world is left, rewriting the slot its earlier captures hold. Never
   *  rejects; a session that cannot answer in time is left without its last stretch. */
  recordOnLeave(): Promise<void>;
  /** Stage the running game for this page's next boot to pick up where it stands; no slot is written. */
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
  // One stamp per session, held from the first capture on: every capture of the session keys and
  // names its slot by it, so a later capture rewrites the same slot instead of adding one.
  let startedAt = deps.sessionStartedAt ?? null;
  const sessionStartedAt = (): number => {
    if (startedAt === null) startedAt = Date.now();
    return startedAt;
  };
  const canSaveReplay = deps.captureReplayFile !== undefined && deps.replayStore !== undefined;
  let replayWrites: Promise<SaveOutcome> = Promise.resolve({ kind: 'saved' });
  const writeReplay = async (): Promise<SaveOutcome> => {
    const capture = deps.captureReplayFile;
    const store = deps.replayStore;
    if (capture === undefined || store === undefined) return { kind: 'failed' };
    try {
      const at = sessionStartedAt();
      const file = await capture({
        savedAt: Date.now(),
        startedAt: at,
        irVersion: deps.host.content.manifest.version,
        identity: {
          clientBuild: CLIENT_BUILD,
          gameVersion: GAME_VERSION,
          contentFingerprint: contentLobbyFingerprint(deps.host.content),
        },
      });
      if (file === null) return { kind: 'saved' };
      await store.write(replaySlotKeyOf(file.startedAt, file.seed), file.bytes, {
        name: replaySlotNameOf(file.mapId, file.startedAt),
        mapId: file.mapId,
        untilTick: file.untilTick,
        seed: file.seed,
        savedAt: file.savedAt,
        clientBuild: file.identity.clientBuild,
        gameVersion: file.identity.gameVersion,
      });
      return { kind: 'saved' };
    } catch (err) {
      diag.warn('save', `writing the session replay failed: ${String(err)}`);
      return { kind: 'failed' };
    }
  };
  const saveReplay = (): Promise<SaveOutcome> => {
    // One capture at a time: a session's captures share a slot, so an earlier one finishing last
    // would overwrite the later recording.
    const outcome = replayWrites.then(writeReplay);
    replayWrites = outcome;
    return outcome;
  };
  const recordOnLeave = async (): Promise<void> => {
    if (!canSaveReplay) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, REPLAY_ON_LEAVE_TIMEOUT_MS);
    });
    await Promise.race([saveReplay(), waited]);
    clearTimeout(timer);
  };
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
    if (!deps.exit.claim()) return { kind: 'cancelled' };
    await recordOnLeave();
    if (elsewhere) {
      try {
        await deps.loadOtherWorld(evaluated.save, picked.raw);
        return { kind: 'loading' };
      } catch (err) {
        diag.warn('save', `the save's own world could not load: ${String(err)}`);
        deps.exit.release();
        return { kind: 'rejected', reason: err instanceof MapChangedSinceSave ? 'mapChanged' : 'wrongMap' };
      }
    }
    try {
      await deps.stagePending(picked.raw);
    } catch {
      deps.exit.release();
      return { kind: 'rejected', reason: 'storage' };
    }
    deps.reload();
    return { kind: 'loading' };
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
    canSaveReplay,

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
        });
        return { kind: 'saved' };
      } catch (err) {
        diag.warn('save', `writing slot ${JSON.stringify(name)} failed: ${String(err)}`);
        return { kind: 'failed' };
      }
    },

    saveReplay,
    recordOnLeave,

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
      const { bytes } = await captureRunning();
      await deps.stagePending(bytes, running);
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
