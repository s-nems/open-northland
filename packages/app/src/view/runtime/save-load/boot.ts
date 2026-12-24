import {
  listedMapChanged,
  MapChangedSinceSave,
} from '@open-northland/client-shell/runtime/save-load/map-rules';
import { diag } from '@open-northland/platform/log';
import { parseSaveGame, type SaveGame } from '@open-northland/sim';
import { decodeSaveText, saveDocumentOf } from '@open-northland/world/session/save-files/codec';
import { parseReplayDocument, type ReplayDocument } from '@open-northland/world/session/save-files/replay';
import { storePendingSession, takePendingSession } from './pending-store.js';
import { worldTokenOf } from './world-names.js';

/** Parse staged text through the same seam that accepted it, and pin it to this boot's world, whose
 *  token `worldTokenOf` names and whose map the game lists with the rules fingerprint `mapRules`. */
export function stagedSaveFrom(text: string, worldToken: string | null, mapRules: string | null): SaveGame {
  const save = parseSaveGame(saveDocumentOf(text));
  const staged = worldTokenOf(save.header);
  if (staged !== worldToken) {
    throw new Error(
      `staged save names world ${JSON.stringify(staged)}, this boot is ${JSON.stringify(worldToken)}`,
    );
  }
  if (listedMapChanged(save.header, mapRules)) throw new MapChangedSinceSave(staged);
  return save;
}

/** A staged replay, with the text it was staged as: the boot hands it on as one string, where the
 *  parsed document's log would be cloned object by object. */
export interface StagedReplay {
  readonly document: ReplayDocument;
  readonly text: string;
  /** The ranked match it is a recording of, by id; null for any other. */
  readonly match: string | null;
}

/** A staged save, with the text it was staged as: a host on another thread takes the text, which
 *  crosses as one string where the parsed save is cloned object by object. A staged replay carries
 *  the recording the boot plays instead. */
export interface StagedSession {
  readonly save: SaveGame | null;
  readonly text: string | null;
  readonly resume: boolean;
  readonly replay: StagedReplay | null;
  /** Stages the same session again, for the boot that follows one a lost download ended. */
  readonly restage: () => Promise<void>;
}

const NOTHING_STAGED: StagedSession = {
  save: null,
  text: null,
  resume: false,
  replay: null,
  restage: async () => undefined,
};

/**
 * The staged session this boot must pick up - a save to restore or a replay to play - or nothing
 * staged for a fresh boot. Taking is destructive, so any failure from here on throws for the entry's
 * halt overlay rather than silently starting a fresh world. An unreadable store degrades to a fresh
 * boot: nothing was staged that could be lost.
 */
export async function takeStagedSession(
  worldToken: string | null,
  mapRules: string | null,
): Promise<StagedSession> {
  let pending: Awaited<ReturnType<typeof takePendingSession>>;
  try {
    pending = await takePendingSession();
  } catch (err) {
    diag.warn('boot', `pending-load store unavailable: ${String(err)}`);
    return NOTHING_STAGED;
  }
  if (pending === null) return NOTHING_STAGED;
  const restage = (): Promise<void> => storePendingSession(pending);
  const text = await decodeSaveText(pending.bytes);
  if (pending.kind === 'replay') {
    const document = parseReplayDocument(text);
    // The embedded restore save parses straight off the document; its text crosses to the worker as
    // one string, where the parsed save would be cloned object by object. A recording that starts
    // from a save of other rules of its map plays another match, as such a save would.
    const save = document.initialSave === null ? null : parseSaveGame(document.initialSave);
    if (save !== null && listedMapChanged(save.header, mapRules)) {
      throw new MapChangedSinceSave(worldTokenOf(save.header));
    }
    return {
      save,
      text: document.initialSave === null ? null : JSON.stringify(document.initialSave),
      resume: false,
      replay: { document, text, match: pending.match },
      restage,
    };
  }
  const save = stagedSaveFrom(text, worldToken, mapRules);
  return { save, text, resume: pending.resume, replay: null, restage };
}
