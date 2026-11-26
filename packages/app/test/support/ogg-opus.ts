import { oggOpus } from '@open-northland/formats/audio/ogg-opus';

const RATE = 48_000;
const PACKET_SAMPLES = 960;
const PRE_SKIP = 312;
/** A 20 ms CELT packet of one frame with no coded data, which decoders play as silence. */
const EMPTY_FRAME = Uint8Array.of(0xf8);

/** An Ogg Opus stream of `seconds` of 1-byte 20 ms packets in `channelCount` channels; its granule
 *  positions claim `claimedSeconds`, which a lying file sets below what its packets hold. */
export function silentOggOpus(seconds: number, claimedSeconds = seconds, channelCount = 1): Uint8Array {
  const count = Math.ceil((seconds * RATE + PRE_SKIP) / PACKET_SAMPLES);
  return oggOpus({
    channelCount,
    inputSampleRate: RATE,
    preSkip: PRE_SKIP,
    packetSamples: PACKET_SAMPLES,
    samples: Math.round(Math.min(seconds, claimedSeconds) * RATE),
    packets: Array.from({ length: count }, () => EMPTY_FRAME),
    serial: 1,
    vendor: 'test',
  });
}
