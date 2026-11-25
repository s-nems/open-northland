import { ASSET_MAX_BYTES } from '@open-northland/data/map-format';
import type { OggOpusEncoder } from '@open-northland/formats/audio/opus';
import { mixToMono } from '@open-northland/formats/audio/pcm';
import type { WavInfo, WavPcm } from '@open-northland/formats/audio/wav';

/** The map format's recording setting: mono, 48 kHz, 32 kbit/s, for every recording a map holds. */
const RECORDING_BITRATE = 32_000;
const BITS_PER_BYTE = 8;
/** The longest source a recording holds at that bitrate within the format's cap, about 393 s. A
 *  longer one is refused before it is decoded, since decoding and encoding it cost minutes of work. */
export const MAX_RECORDING_SECONDS = (ASSET_MAX_BYTES['audio/ogg'] * BITS_PER_BYTE) / RECORDING_BITRATE;
/** A source is mono or stereo, as every corpus clip is mono. */
export const MAX_RECORDING_CHANNELS = 2;
/** The highest rate a source is read at, the recording's own; every corpus clip is at 44.1 kHz. */
export const MAX_RECORDING_SAMPLE_RATE = 48_000;
/** The most samples a source decodes to across its channels, which bounds the decode's memory: the
 *  longest recording in stereo at the highest rate, about 37.7 million, 151 MB as 32-bit floats. */
const MAX_RECORDING_SAMPLES = Math.floor(
  MAX_RECORDING_SECONDS * MAX_RECORDING_SAMPLE_RATE * MAX_RECORDING_CHANNELS,
);

/** Why a source gives no recording, read from its header before any sample is decoded. */
export type RecordingRefusal =
  | { readonly kind: 'silent' }
  | { readonly kind: 'channels'; readonly channels: number }
  | { readonly kind: 'rate'; readonly sampleRate: number }
  | { readonly kind: 'samples'; readonly samples: number; readonly max: number }
  | { readonly kind: 'long'; readonly seconds: number; readonly max: number };

/** Why a source of this shape gives no recording, or null when it is one a recording takes. */
export function recordingRefusal({ frames, sampleRate, channelCount }: WavInfo): RecordingRefusal | null {
  if (frames === 0) return { kind: 'silent' };
  if (channelCount > MAX_RECORDING_CHANNELS) return { kind: 'channels', channels: channelCount };
  if (sampleRate > MAX_RECORDING_SAMPLE_RATE) return { kind: 'rate', sampleRate };
  const samples = frames * channelCount;
  if (samples > MAX_RECORDING_SAMPLES) return { kind: 'samples', samples, max: MAX_RECORDING_SAMPLES };
  const seconds = frames / sampleRate;
  if (seconds > MAX_RECORDING_SECONDS) return { kind: 'long', seconds, max: MAX_RECORDING_SECONDS };
  return null;
}

/** The Ogg Opus recording of decoded `pcm` in the format's setting: its channels mixed to one. */
export function encodeRecording(pcm: WavPcm, encode: OggOpusEncoder): Uint8Array {
  return encode([mixToMono(pcm.channels)], pcm.sampleRate, RECORDING_BITRATE);
}
