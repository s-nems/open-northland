import { messages } from '@open-northland/i18n';
import { storePendingReplay } from '../../runtime/save-load/pending-store.js';
import type { SessionRecording } from '../../runtime/save-load/recording.js';
import type { WorldExit } from '../../runtime/world/exit.js';

/** Plays this device's recording of the match, or answers why it cannot. `play` leaves the game for the staged
 *  replay of a match on `mapId`. */
export async function watchReplay(
  recording: Pick<SessionRecording, 'save' | 'last'>,
  exit: Pick<WorldExit, 'leave'>,
  play: (mapId: string) => void,
): Promise<string | null> {
  // Once the room closed no world answers for a new recording; the result's own stands then.
  await recording.save();
  const file = recording.last();
  if (file === null) return messages().rankedGame.result.noReplay;
  try {
    await exit.leave(
      () => storePendingReplay(file.bytes),
      async () => play(file.mapId),
    );
    return null;
  } catch {
    return messages().hud.loadErrors.storage;
  }
}
