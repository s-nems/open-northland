import {
  integratedLoudness,
  levellingGainDb,
  MUSIC_LOUDNESS_TARGET_LUFS,
  samplePeakDb,
  VOICE_LOUDNESS_TARGET_LUFS,
  withGainDb,
} from '@open-northland/formats/audio/loudness';
import type { OggOpusEncoder } from '@open-northland/formats/audio/opus';
import { mixToMono } from '@open-northland/formats/audio/pcm';
import type { WavInfo, WavPcm } from '@open-northland/formats/audio/wav';
import { maxRecordingSeconds, RECORDING_PROFILES, type RecordingProfile } from '@open-northland/map-format';

/** A source is mono or stereo, as every corpus clip is mono. */
export const MAX_RECORDING_CHANNELS = 2;
/** The highest rate a source is read at, the recording's own; every corpus clip is at 44.1 kHz.
 *  With the length and channel caps it bounds a decode at the longest music recording in stereo at
 *  this rate, about 50.3 million samples, 201 MB as 32-bit floats. */
export const MAX_RECORDING_SAMPLE_RATE = 48_000;

/** The loudness each profile's recordings are levelled toward when an author's upload is levelled. */
const LOUDNESS_TARGETS: Readonly<Record<RecordingProfile, number>> = {
  voice: VOICE_LOUDNESS_TARGET_LUFS,
  music: MUSIC_LOUDNESS_TARGET_LUFS,
};

/** Why a source gives no recording, read from its header before any sample is decoded. */
export type RecordingRefusal =
  | { readonly kind: 'silent' }
  | { readonly kind: 'channels'; readonly channels: number }
  | { readonly kind: 'rate'; readonly sampleRate: number }
  | { readonly kind: 'long'; readonly seconds: number; readonly max: number };

/** Why a source of this shape gives no recording of `profile`, or null when it is one the profile
 *  takes. A source longer than a recording holds is refused before it is decoded, since decoding and
 *  encoding it cost minutes of work. */
export function recordingRefusal(
  { frames, sampleRate, channelCount }: WavInfo,
  profile: RecordingProfile = 'voice',
): RecordingRefusal | null {
  if (frames === 0) return { kind: 'silent' };
  if (channelCount > MAX_RECORDING_CHANNELS) return { kind: 'channels', channels: channelCount };
  if (sampleRate > MAX_RECORDING_SAMPLE_RATE) return { kind: 'rate', sampleRate };
  const seconds = frames / sampleRate;
  const max = maxRecordingSeconds(profile);
  if (seconds > max) return { kind: 'long', seconds, max };
  return null;
}

/** How a source becomes a recording: its profile, and whether its loudness is levelled first. The
 *  converter keeps an original's level; the editor levels an author's upload. */
export interface RecordingEncoding {
  readonly profile: RecordingProfile;
  readonly levelled: boolean;
}

const ORIGINAL_VOICE: RecordingEncoding = { profile: 'voice', levelled: false };

/** The Ogg Opus recording of decoded `pcm` in the format's setting for its profile: mixed to mono for
 *  a voice, stereo for music, a mono source played on both sides. */
export function encodeRecording(
  pcm: WavPcm,
  encode: OggOpusEncoder,
  { profile, levelled }: RecordingEncoding = ORIGINAL_VOICE,
): Uint8Array {
  const { channels: count, bitrate } = RECORDING_PROFILES[profile];
  const channels = count === 1 ? [mixToMono(pcm.channels)] : stereo(pcm.channels);
  const frames = channels[0]?.length ?? 0;
  const gainDb = levelled
    ? levellingGainDb(
        integratedLoudness(channels, frames, pcm.sampleRate),
        samplePeakDb(channels, frames),
        LOUDNESS_TARGETS[profile],
      )
    : 0;
  return encode(gainDb === 0 ? channels : withGainDb(channels, gainDb), pcm.sampleRate, bitrate);
}

function stereo(channels: readonly Float32Array[]): Float32Array[] {
  const [left, right = left] = channels;
  return left === undefined || right === undefined ? [] : [left, right];
}
