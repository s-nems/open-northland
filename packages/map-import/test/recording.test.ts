import {
  integratedLoudness,
  MUSIC_LOUDNESS_TARGET_LUFS,
  VOICE_LOUDNESS_TARGET_LUFS,
} from '@open-northland/formats/audio/loudness';
import { RECORDING_PROFILES } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { encodeRecording } from '../src/recording.js';

const SAMPLE_RATE = 48_000;
const TONE_HZ = 1_000;
/** A quiet tone, about -43 LUFS: levelling lifts it without reaching the peak cap. */
const QUIET_AMPLITUDE = 0.01;
/** How close the levelled loudness lands to its target, in LU. */
const TOLERANCE_LU = 0.1;

function tone(seconds: number): Float32Array {
  const samples = new Float32Array(seconds * SAMPLE_RATE);
  for (let i = 0; i < samples.length; i++)
    samples[i] = QUIET_AMPLITUDE * Math.sin((2 * Math.PI * TONE_HZ * i) / SAMPLE_RATE);
  return samples;
}

/** Encodes `channels` with a stand-in encoder that keeps what it was given. */
function encoded(channels: Float32Array[], profile: 'voice' | 'music', levelled: boolean) {
  let given: { channels: readonly Float32Array[]; bitrate: number } | null = null;
  encodeRecording(
    { sampleRate: SAMPLE_RATE, channels },
    (samples, _rate, bitrate) => {
      given = { channels: samples, bitrate };
      return new Uint8Array();
    },
    { profile, levelled },
  );
  if (given === null) throw new Error('the encoder ran');
  return given as { channels: readonly Float32Array[]; bitrate: number };
}

const loudnessOf = (channels: readonly Float32Array[]) =>
  integratedLoudness(channels, channels[0]?.length ?? 0, SAMPLE_RATE);

describe('encoding a recording', () => {
  it('levels an upload to its profile’s target, a voice mono and music stereo', () => {
    const voice = encoded([tone(3)], 'voice', true);
    expect(voice.channels).toHaveLength(1);
    expect(voice.bitrate).toBe(RECORDING_PROFILES.voice.bitrate);
    expect(Math.abs(loudnessOf(voice.channels) - VOICE_LOUDNESS_TARGET_LUFS)).toBeLessThan(TOLERANCE_LU);

    const music = encoded([tone(3)], 'music', true);
    expect(music.channels).toHaveLength(2);
    expect(music.bitrate).toBe(RECORDING_PROFILES.music.bitrate);
    expect(Math.abs(loudnessOf(music.channels) - MUSIC_LOUDNESS_TARGET_LUFS)).toBeLessThan(TOLERANCE_LU);
  });

  it('keeps an original’s level', () => {
    const source = tone(3);
    expect(encoded([source], 'voice', false).channels[0]).toEqual(source);
  });
});
