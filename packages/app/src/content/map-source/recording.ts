import { MAX_RECORDING_SECONDS } from '@open-northland/data/map-format';
import { MAX_OPUS_PACKET_SECONDS, oggOpusSeconds } from '@open-northland/formats/audio/ogg-opus';

/** Bounds a recording's length before the narration decodes it whole: one well-formed Ogg Opus
 *  stream whose packets last no longer than the format's longest recording, its last packet's padding
 *  past the source allowed. Its packets decide, never its granule positions. */
export function boundedMapRecording(bytes: Uint8Array): boolean {
  const seconds = oggOpusSeconds(bytes);
  return seconds !== null && seconds <= MAX_RECORDING_SECONDS + MAX_OPUS_PACKET_SECONDS;
}
