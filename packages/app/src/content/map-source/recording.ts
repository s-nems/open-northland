import { MAX_OPUS_PACKET_SECONDS, oggOpusLength } from '@open-northland/formats/audio/ogg-opus';
import { maxRecordingSeconds, recordingProfileOf } from '@open-northland/map-format';

/** Bounds what the game decodes a recording to before it decodes it whole: one well-formed Ogg Opus
 *  stream, mono or stereo as the format's profiles store it, whose packets last no longer than its
 *  profile's longest recording, its last packet's padding past the source allowed. Its packets
 *  decide, never its granule positions. */
export function boundedMapRecording(bytes: Uint8Array): boolean {
  const length = oggOpusLength(bytes);
  const profile = length === null ? null : recordingProfileOf(length.channels);
  return (
    length !== null &&
    profile !== null &&
    length.seconds <= maxRecordingSeconds(profile) + MAX_OPUS_PACKET_SECONDS
  );
}
