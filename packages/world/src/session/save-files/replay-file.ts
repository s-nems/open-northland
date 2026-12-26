import { isRecording, recordingIdentity } from '@open-northland/net-protocol';
import { RecordedOnOtherBuild, readRecording, replayTextOf } from '../recording/read.js';
import { compressSaveText, decodeSaveText, type SaveBytes } from './codec.js';
import { parseReplayDocument, type ReplayBuild, type ReplayDocument } from './replay.js';

/** A replay as the store and the boot take it: its bytes, and the document they hold. */
export interface ReplayFile {
  readonly document: ReplayDocument;
  readonly bytes: SaveBytes;
}

/**
 * Read a file picked to be watched on the build `on`: a replay stays as it is, a relay's
 * recording becomes the replay it plays back as. Throws on a file that is neither, and
 * `RecordedOnOtherBuild` for a recording of another build. A replay of another build is returned:
 * `replayRefusalOn` says so of it whenever it is to be played.
 */
export async function readReplayFile(bytes: SaveBytes, on: ReplayBuild): Promise<ReplayFile> {
  const text = await decodeSaveText(bytes);
  if (!isRecording(text)) return { document: parseReplayDocument(text), bytes };
  const { client, version } = recordingIdentity(text);
  if (client !== on.clientBuild || version !== on.gameVersion) throw new RecordedOnOtherBuild(version);
  const converted = replayTextOf(readRecording(text), on);
  return { document: parseReplayDocument(converted), bytes: await compressSaveText(converted) };
}
