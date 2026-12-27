import { messages } from '@open-northland/i18n';
import type { LaunchEntry } from '../../../launch.js';
import { clearPendingLoad } from '../../../view/runtime/save-load/pending-store.js';

/** Stages a session's bytes and launches the entry that takes them; answers the error to show, if any. */
export type SaveHandoff = (stage: () => Promise<void>, search: string) => Promise<string | null>;

/** One hand-off at a time: the entry downloading behind the screen owns the staged bytes, and a second
 *  one would swap them under it. Nothing launches once `left` says the player went to another screen. */
export function createSaveHandoff(launch: LaunchEntry, left: AbortSignal): SaveHandoff {
  let handedOff = false;
  return async (stage, search) => {
    if (handedOff || left.aborted) return null;
    try {
      await stage();
    } catch {
      return messages().hud.loadErrors.storage;
    }
    if (left.aborted) {
      await clearPendingLoad();
      return null;
    }
    handedOff = true;
    launch(search, () => {
      handedOff = false;
      // Another entry is loading, or this one failed: no boot may claim the bytes.
      void clearPendingLoad();
    });
    return null;
  };
}
