import type { SoundQuality } from '@open-northland/data';
import { encodeFlac } from '@open-northland/formats/audio/flac';
import { toInt16 } from '@open-northland/formats/audio/pcm';
import { decodeWav } from '@open-northland/formats/audio/wav';
import { pipelineOpus } from '../../opus.js';

/** Turns one source wav into one quality's bytes. */
export type SoundEncoder = (wav: Uint8Array, quality: SoundQuality) => Promise<Uint8Array>;

/**
 * Opus bit rate for the compact copy. The source clips are 22.05 kHz mono, so they carry nothing above
 * 11 kHz; the Opus project's recommended settings place mono music at 48 kbit/s and above as
 * transparent for most listeners, and speech needs less.
 */
const COMPACT_OPUS_BITRATE = 48_000;

/**
 * The served encodings: `lossless` is FLAC from the in-repo encoder, `compact` is Ogg Opus from
 * libopus's WebAssembly build, so building content needs nothing outside npm.
 *
 * A looped terrain bed stays FLAC in the compact quality as well (the index's `losslessOnly`): a lossy
 * encode does not keep the seam where the loop's end meets its start clean.
 */
export const encodeSound: SoundEncoder = async (wav, quality) => {
  const pcm = decodeWav(wav);
  return quality === 'lossless'
    ? encodeFlac({ sampleRate: pcm.sampleRate, channels: pcm.channels.map(toInt16) })
    : (await pipelineOpus())(pcm.channels, pcm.sampleRate, COMPACT_OPUS_BITRATE);
};
