import { ASSET_MAX_BYTES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import type { RenderedPages } from '../src/briefing.js';
import { convertBriefingVoices } from '../src/voices.js';
import { testFolder } from './support/folder.js';
import { testOpus } from './support/opus.js';

const WAVE_FORMAT_PCM = 1;
const MONO = 1;
const PCM_8_BIT = 8;
const FMT_BYTES = 16;
const SILENCE_8_BIT = 128;
const RECORDING_BITRATE = 32_000;
const BITS_PER_BYTE = 8;
/** A rate whose ratio to 48 kHz needs more resampling phases than the resampler builds. */
const ODD_RATE = 22051;
const PLAIN_RATE = 22050;
/** The lowest rate a wav decodes at, so a long clip stays a small file. */
const LOW_RATE = 3000;

/** An 8-bit PCM wav of `frames` silent samples at `rate` in each of `channels`. */
function silentWav(rate: number, frames: number, channels = MONO): Uint8Array {
  const dataBytes = frames * channels;
  const bytes = new Uint8Array(44 + dataBytes).fill(SILENCE_8_BIT);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => bytes.set(new TextEncoder().encode(text), at);
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, FMT_BYTES, true);
  view.setUint16(20, WAVE_FORMAT_PCM, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels, true);
  view.setUint16(32, channels, true);
  view.setUint16(34, PCM_8_BIT, true);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  return bytes;
}

/** One page that speaks clips `ids` in Polish. */
const speaking = (...ids: number[]): RenderedPages => ({
  pol: { '0': ids.map((id) => ({ kind: 'callback', args: [2000, id, 0] as [number, number, number] })) },
});

describe('convertBriefingVoices', () => {
  it('leaves out a clip that does not convert and keeps the others', async () => {
    const dir = testFolder();
    dir.write('sfx/pol/0001.wav', silentWav(ODD_RATE, PLAIN_RATE));
    dir.write('sfx/pol/0002.wav', silentWav(PLAIN_RATE, PLAIN_RATE));
    const recordings = await convertBriefingVoices(dir.folder, speaking(1, 2), testOpus);
    expect([...recordings.keys()]).toEqual(['pol:2']);
    expect(dir.warnings).toEqual([expect.stringContaining('sfx/pol/0001.wav does not convert')]);
  });

  it('leaves out a clip of more than two channels or past the highest rate before decoding it', async () => {
    const SURROUND = 3;
    const FAST_RATE = 96_000;
    const dir = testFolder();
    dir.write('sfx/pol/0001.wav', silentWav(PLAIN_RATE, PLAIN_RATE, SURROUND));
    dir.write('sfx/pol/0002.wav', silentWav(FAST_RATE, FAST_RATE));
    const recordings = await convertBriefingVoices(dir.folder, speaking(1, 2), testOpus);
    expect(recordings.size).toBe(0);
    expect(dir.warnings).toEqual([
      expect.stringContaining('sfx/pol/0001.wav has 3 channels'),
      expect.stringContaining('sfx/pol/0002.wav runs at 96000 Hz'),
    ]);
  });

  it('leaves out a clip whose samples across its channels pass the decode budget', async () => {
    const STEREO = 2;
    const HIGHEST_RATE = 48_000;
    const longest = (ASSET_MAX_BYTES['audio/ogg'] * BITS_PER_BYTE) / RECORDING_BITRATE;
    const dir = testFolder();
    dir.write('sfx/pol/0001.wav', silentWav(HIGHEST_RATE, Math.ceil(longest * HIGHEST_RATE) + 1, STEREO));
    const recordings = await convertBriefingVoices(dir.folder, speaking(1), testOpus);
    expect(recordings.size).toBe(0);
    expect(dir.warnings).toEqual([expect.stringContaining('samples, more than a recording takes')]);
  });

  it('leaves out a clip longer than a recording holds before decoding it', async () => {
    const longest = (ASSET_MAX_BYTES['audio/ogg'] * BITS_PER_BYTE) / RECORDING_BITRATE;
    const dir = testFolder();
    dir.write('sfx/pol/0001.wav', silentWav(LOW_RATE, Math.ceil((longest + 1) * LOW_RATE)));
    const recordings = await convertBriefingVoices(dir.folder, speaking(1), testOpus);
    expect(recordings.size).toBe(0);
    expect(dir.warnings).toEqual([expect.stringContaining('sfx/pol/0001.wav runs 394 s')]);
  });
});
