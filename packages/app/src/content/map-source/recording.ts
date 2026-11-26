import { MAX_RECORDING_SECONDS, RECORDING_CHANNELS } from '@open-northland/data/map-format';
import { MAX_OPUS_PACKET_SECONDS, oggOpusLength } from '@open-northland/formats/audio/ogg-opus';

/** Bounds what the narration decodes a recording to before it decodes it whole: one well-formed
 *  Ogg Opus stream, mono as the format stores every recording, whose packets last no longer than
 *  the format's longest recording, its last packet's padding past the source allowed. Its packets
 *  decide, never its granule positions. */
export function boundedMapRecording(bytes: Uint8Array): boolean {
  const length = oggOpusLength(bytes);
  return (
    length !== null &&
    length.channels === RECORDING_CHANNELS &&
    length.seconds <= MAX_RECORDING_SECONDS + MAX_OPUS_PACKET_SECONDS
  );
}
