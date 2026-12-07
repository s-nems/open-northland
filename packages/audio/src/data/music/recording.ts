import type { MusicTrack } from './manifest.js';
import { type MusicSequence, type MusicTiming, trackRotation } from './sequence.js';

/** The file name a map recording plays under, which the player reads from the map, not the music tree. */
const RECORDING_FILE_PREFIX = 'map-recording:';

/** How a map recording hands over to itself as it loops: a short fade, a breath, and its start again.
 *  Approximation, tuned by ear. */
export const RECORDING_LOOP_TIMING: MusicTiming = { fadeS: 1, gapS: 1, fadeInS: 0 };

/** The track of the map's recording `asset`: the whole file, at the level the editor levelled it to. */
export function recordingTrack(asset: string): MusicTrack {
  return {
    file: `${RECORDING_FILE_PREFIX}${asset}`,
    // No loop region: each pass plays the file through.
    loopStartS: 0,
    loopEndS: Number.POSITIVE_INFINITY,
    loudnessLufs: null,
    gainDb: 0,
    // The asset id is the head of the SHA-256 of the recording's bytes.
    segmentSha256: asset,
  };
}

/** The recording a track file names, or null for a file of the music tree. */
export function recordingOfFile(file: string): string | null {
  return file.startsWith(RECORDING_FILE_PREFIX) ? file.slice(RECORDING_FILE_PREFIX.length) : null;
}

/** The map's recording `asset` played over and over. */
export function recordingLoop(asset: string): MusicSequence {
  return trackRotation([recordingTrack(asset)], RECORDING_LOOP_TIMING);
}
