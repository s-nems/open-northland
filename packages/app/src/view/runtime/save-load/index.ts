import { reloadDocument } from '@open-northland/client-shell/page/navigation-guard';
import { browserSaveStore } from '@open-northland/client-shell/runtime/save-load/store-browser';
import type { SaveGame } from '@open-northland/sim';
import { type SaveLoadDeps, type SaveLoadSession, saveLoadSession } from './controller.js';
import { browserSaveDownload, pickSaveFile } from './file-access.js';
import { storePendingLoad } from './pending-store.js';
import { browserReplayStore } from './replay-store.js';

export { type StagedSession, takeStagedSession } from './boot.js';
export type { GameSaveOutcome, LoadOutcome, SaveLoadSession, SaveOutcome } from './controller.js';
export { saveLoadSession } from './controller.js';
export { evaluateSaveFile, type LiveWorldIdentity, type SaveRejection } from './evaluate.js';
export { restoredControlGroups, type SavedView, savedView } from './view-state.js';

export interface SaveLoadSessionOptions
  extends Pick<
    SaveLoadDeps,
    | 'sessionMetadata'
    | 'viewState'
    | 'presentation'
    | 'captureSave'
    | 'captureSaveFile'
    | 'captureReplayFile'
    | 'worldSeed'
    | 'worldTitle'
    | 'captureThumbnail'
    | 'exit'
    | 'holdsBack'
  > {
  readonly host: SaveLoadDeps['host'];
  readonly parent?: SaveGame;
  readonly loadOtherWorld: SaveLoadDeps['loadOtherWorld'];
  readonly worldToken: string | null;
  readonly subMapId: string | null;
  readonly mapRulesFingerprint: string | null;
  /** The search that relaunches this session's world and seats; absent, a save records none. */
  readonly entrySearch?: string;
  readonly setPaused: (paused: boolean) => void;
  readonly isPaused: () => boolean;
}

export function createSaveLoadSession(opts: SaveLoadSessionOptions): SaveLoadSession {
  return saveLoadSession({
    ...opts,
    entrySearch: opts.entrySearch ?? null,
    reload: reloadDocument,
    stagePending: storePendingLoad,
    store: browserSaveStore(),
    replayStore: browserReplayStore(),
    pickFile: pickSaveFile,
    downloadSave: browserSaveDownload,
  });
}
