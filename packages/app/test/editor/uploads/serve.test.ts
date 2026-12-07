import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { lazyOggOpusEncoder, OGG_OPUS_WASM } from '@open-northland/formats/audio/opus';
import { maxRecordingSeconds } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  convertUpload,
  type DecodedPicture,
  MAX_UPLOAD_PIXELS,
  type UploadCodecs,
} from '../../../src/editor/uploads/serve.js';

const opus = lazyOggOpusEncoder(() => readFile(createRequire(import.meta.url).resolve(OGG_OPUS_WASM)));
const STEREO = 2;
const RATE = 48_000;
/** The lowest rate a wav decodes at, so a long recording stays a small file. */
const LOW_RATE = 3000;
/** A rate whose ratio to 48 kHz needs more resampling phases than the resampler builds. */
const ODD_RATE = 22_051;
/** OpusHead's channel count, after the Ogg page header (27 bytes and one lacing byte) and 9 bytes. */
const OPUS_HEAD_CHANNELS_AT = 28 + 9;

/** A 16-bit PCM wav of `frames` frames of a quiet ramp in each of `channels`. */
function wav(rate: number, frames: number, channels: number): Uint8Array<ArrayBuffer> {
  const dataBytes = frames * channels * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => bytes.set(new TextEncoder().encode(text), at);
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let sample = 0; sample < frames * channels; sample++)
    view.setInt16(44 + sample * 2, sample % 512, true);
  return bytes;
}

/** A PNG's signature and header chunk, declaring `width` x `height`. */
function pngHeader(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

/** Codecs whose picture decoder must not run. */
const noPictures: UploadCodecs = {
  opus,
  picture: () => Promise.reject(new Error('the picture decoder ran')),
};

describe('converting an upload', () => {
  it('converts a stereo WAV for a voice to one mono Ogg Opus recording, and keeps it stereo as music', async () => {
    const channelsOf = async (profile?: 'voice' | 'music') => {
      const request = { id: 1, kind: 'wav', bytes: wav(RATE, RATE, STEREO) } as const;
      const outcome = await convertUpload(
        profile === undefined ? request : { ...request, profile },
        noPictures,
      );
      if (!('upload' in outcome) || outcome.upload.kind !== 'recording') throw new Error('no recording');
      const { ogg } = outcome.upload;
      expect(new TextDecoder().decode(ogg.subarray(0, 4))).toBe('OggS');
      return ogg[OPUS_HEAD_CHANNELS_AT];
    };
    expect(await channelsOf('voice')).toBe(1);
    expect(await channelsOf('music')).toBe(STEREO);
    // Uploaded for no place of its own, a stereo source keeps its stereo.
    expect(await channelsOf()).toBe(STEREO);
  });

  it('refuses a WAV longer than a recording holds before its samples decode', async () => {
    const max = maxRecordingSeconds('voice');
    const frames = Math.ceil((max + 1) * LOW_RATE);
    const outcome = await convertUpload({ id: 1, kind: 'wav', bytes: wav(LOW_RATE, frames, 1) }, noPictures);
    expect(outcome).toEqual({
      refusal: { kind: 'recording', refusal: { kind: 'long', seconds: frames / LOW_RATE, max } },
    });
  });

  it('refuses a file no decoder reads, and a recording the encoder does not convert, as unreadable', async () => {
    const broken = wav(RATE, RATE, 1).slice(0, 30);
    const odd = wav(ODD_RATE, ODD_RATE, 1);
    const random = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const outcomes = await Promise.all([
      convertUpload({ id: 1, kind: 'wav', bytes: broken }, noPictures),
      convertUpload({ id: 1, kind: 'wav', bytes: odd }, noPictures),
      convertUpload({ id: 1, kind: 'picture', bytes: random }, noPictures),
    ]);
    expect(outcomes).toEqual([
      { refusal: { kind: 'unreadable', as: 'recording' } },
      { refusal: { kind: 'unreadable', as: 'recording' } },
      { refusal: { kind: 'unreadable', as: 'picture' } },
    ]);
  });

  it('refuses a picture that declares more pixels than the budget before it decodes', async () => {
    const side = Math.sqrt(MAX_UPLOAD_PIXELS) + 1;
    const outcome = await convertUpload({ id: 1, kind: 'picture', bytes: pngHeader(side, side) }, noPictures);
    expect(outcome).toEqual({
      refusal: { kind: 'pixels', width: side, height: side, max: MAX_UPLOAD_PIXELS },
    });
  });

  it('fits a decoded picture, names its source, and lets the decoded picture go', async () => {
    let closed = false;
    const decoded: DecodedPicture = {
      width: 1600,
      height: 1200,
      encode: async ({ width, height }) => [
        { type: 'image/png', bytes: new Uint8Array(width * height), lossy: false },
        { type: 'image/webp', bytes: new Uint8Array(width), lossy: true },
      ],
      close: () => {
        closed = true;
      },
    };
    const codecs: UploadCodecs = { opus, picture: async () => decoded };
    const outcome = await convertUpload({ id: 1, kind: 'picture', bytes: pngHeader(1600, 1200) }, codecs);
    expect(outcome).toMatchObject({
      upload: {
        kind: 'picture',
        type: 'image/webp',
        width: 1024,
        height: 768,
        source: { width: 1600, height: 1200 },
      },
    });
    expect(closed).toBe(true);
  });
});
