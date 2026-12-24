import type { ApiResult } from '@open-northland/client-shell/api/client';
import { UNREACHABLE } from '@open-northland/client-shell/api/client';
import { rankedPath } from '@open-northland/client-shell/api/ranked';
import { readBodyCapped } from '@open-northland/content/net';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_RECORDING_BYTES } from '@open-northland/net-protocol';
import {
  API_PARAM,
  apiStoppedAnswering,
  automationWithoutServer,
  fastestApi,
} from '@open-northland/platform/api-address';
import { GAME_VERSION } from '@open-northland/platform/build-version';
import { diag } from '@open-northland/platform/log';
import { RecordedOnOtherBuild } from '@open-northland/world/session/recording/read';
import type { SaveBytes } from '@open-northland/world/session/save-files/codec';
import { type ReplayFile, readReplayFile } from '@open-northland/world/session/save-files/replay-file';
import type { LaunchEntry } from '../../../../launch.js';
import { storePendingReplay } from '../../../../view/runtime/save-load/pending-store.js';
import { createSaveHandoff } from '../../saves/handoff.js';
import { lacksReplayMap, replaySearch, THIS_BUILD } from '../../saves/replay-play.js';
import { isolated } from '../format.js';

const HTTP_NOT_FOUND = 404;

/** The recording as the server keeps it. A read open to every page and too large for the JSON calls, so
 *  it goes straight from the page in the desktop app too. */
export async function downloadRecording(match: string, left: AbortSignal): Promise<ApiResult<SaveBytes>> {
  if (automationWithoutServer(API_PARAM)) return { ok: false, error: UNREACHABLE };
  const base = await fastestApi();
  const path = rankedPath(`matches/${encodeURIComponent(match)}/replay`);
  try {
    const response = await fetch(base + path, { credentials: 'omit', signal: left });
    const bytes = response.ok ? await readBodyCapped(response, MAX_RECORDING_BYTES) : null;
    if (bytes !== null) return { ok: true, value: new Uint8Array(bytes) };
    diag.warn('api', 'no recording of a ranked match', { path, status: response.status });
    return { ok: false, error: { error: response.status === HTTP_NOT_FOUND ? 'notFound' : 'internal' } };
  } catch (error) {
    if (!left.aborted) apiStoppedAnswering(base);
    diag.warn('api', 'the server did not answer', { path, error: String(error) });
    return { ok: false, error: UNREACHABLE };
  }
}

/** Fetches the match's recording and leaves for the entry that plays it; answers why it did not, null
 *  when the game takes over or the player left. */
export function replayWatcher(launch: LaunchEntry, left: AbortSignal) {
  const handOff = createSaveHandoff(launch, left);
  return async (match: string, progress: (text: string) => void): Promise<string | null> => {
    const copy = messages().ranking.replay;
    const { saveList } = messages();
    progress(copy.downloading);
    const recording = await downloadRecording(match, left);
    if (left.aborted) return null;
    if (!recording.ok) return recording.error.error === 'notFound' ? copy.missing : copy.failed;
    progress(saveList.replayPreparing);
    let replay: ReplayFile;
    try {
      replay = await readReplayFile(recording.value, THIS_BUILD);
    } catch (error) {
      if (error instanceof RecordedOnOtherBuild) {
        return formatMessage(copy.otherVersion, {
          version: isolated(error.version),
          own: isolated(GAME_VERSION),
        });
      }
      diag.warn('api', 'a recording this build cannot read', { match, error: String(error) });
      return saveList.replayCorrupt;
    }
    if (await lacksReplayMap(replay.document)) return saveList.replayNoMap;
    const { world } = replay.document.descriptor;
    return handOff(
      () => storePendingReplay(replay.bytes),
      replaySearch(world.kind === 'map' ? world.mapId : ''),
    );
  };
}
