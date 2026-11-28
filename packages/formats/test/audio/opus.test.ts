import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Decoder } from '@evan/opus/wasm/index.mjs';
import { describe, expect, it } from 'vitest';
import { oggStream } from '../../src/audio/ogg.js';
import { oggOpus } from '../../src/audio/ogg-opus.js';
import {
  lazyOggOpusEncoder,
  loadOggOpusDecoder,
  OGG_OPUS_DECODER_WASM,
  OGG_OPUS_WASM,
} from '../../src/audio/opus.js';

const wasmOf = (specifier: string) => readFile(createRequire(import.meta.url).resolve(specifier));
const encoder = lazyOggOpusEncoder(() => wasmOf(OGG_OPUS_WASM));
const decoder = wasmOf(OGG_OPUS_DECODER_WASM).then(loadOggOpusDecoder);

const OPUS_RATE = 48000;
const PACKET_SAMPLES = 960;
const SOURCE_RATE = 22050;
const TONE_HZ = 440;
const BITRATE = 32_000;
/** The Ogg page header fields this test reads. */
const PAGE_SEGMENTS_AT = 26;
const PAGE_LACING_AT = 27;
const LACING_CONTINUES = 255;
/** OpusHead's pre-skip, a little-endian u16. */
const PRE_SKIP_AT = 10;

/** The packets of a single-stream Ogg file, its two header packets first. */
function oggPackets(bytes: Uint8Array): Uint8Array[] {
  const packets: Uint8Array[] = [];
  let partial: number[] = [];
  for (let at = 0; at < bytes.length; ) {
    const count = bytes[at + PAGE_SEGMENTS_AT] ?? 0;
    let body = at + PAGE_LACING_AT + count;
    for (const length of bytes.subarray(at + PAGE_LACING_AT, at + PAGE_LACING_AT + count)) {
      partial.push(...bytes.subarray(body, body + length));
      body += length;
      if (length < LACING_CONTINUES) {
        packets.push(Uint8Array.from(partial));
        partial = [];
      }
    }
    at = body;
  }
  return packets;
}

describe('the Ogg Opus encoder', () => {
  it('encodes a clip at another rate to a file that decodes back to its length at 48 kHz', async () => {
    const seconds = 0.5;
    const tone = Float32Array.from(
      { length: SOURCE_RATE * seconds },
      (_, i) => Math.sin((2 * Math.PI * TONE_HZ * i) / SOURCE_RATE) / 2,
    );
    const file = (await encoder())([tone], SOURCE_RATE, BITRATE);
    const [head, tags, ...audio] = oggPackets(file);
    expect(new TextDecoder().decode(head?.subarray(0, 8))).toBe('OpusHead');
    expect(new TextDecoder().decode(tags?.subarray(0, 8))).toBe('OpusTags');
    const preSkip = new DataView((head ?? new Uint8Array(PRE_SKIP_AT + 2)).buffer).getUint16(
      PRE_SKIP_AT,
      true,
    );

    const decoder = new Decoder({ channels: 1, sample_rate: OPUS_RATE });
    let decoded = 0;
    for (const packet of audio) decoded += decoder.decode(packet).byteLength / Int16Array.BYTES_PER_ELEMENT;
    decoder.drop();
    expect(Math.abs(decoded - preSkip - OPUS_RATE * seconds)).toBeLessThan(PACKET_SAMPLES);
  });
});

describe('the Ogg Opus decoder', () => {
  /** `seconds` of a tone at 48 kHz, so the decoded length is the source's exactly. */
  const tone = (seconds: number, hz = TONE_HZ) =>
    Float32Array.from(
      { length: OPUS_RATE * seconds },
      (_, i) => Math.sin((2 * Math.PI * hz * i) / OPUS_RATE) / 2,
    );
  const rms = (samples: Float32Array) =>
    Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);

  it('decodes an encoded clip to its source length at 48 kHz, the pre-skip dropped and the end trimmed', async () => {
    const source = tone(0.5);
    const decoded = (await decoder)((await encoder())([source], OPUS_RATE, BITRATE));
    expect(decoded?.sampleRate).toBe(OPUS_RATE);
    expect(decoded?.channels).toHaveLength(1);
    const [samples] = decoded?.channels ?? [];
    expect(samples?.length).toBe(source.length);
    // The pre-skip aligns the decoded signal with its source: what is left over is coding noise.
    const error = Float32Array.from(samples ?? [], (s, i) => s - (source[i] ?? 0));
    expect(rms(error)).toBeLessThan(rms(source) / 4);
  });

  it('keeps two channels apart', async () => {
    const left = tone(0.2);
    const right = new Float32Array(left.length);
    const decoded = (await decoder)((await encoder())([left, right], OPUS_RATE, BITRATE));
    const [l, r] = decoded?.channels ?? [];
    expect(rms(l ?? new Float32Array(1))).toBeGreaterThan(rms(left) / 2);
    expect(rms(r ?? new Float32Array(1))).toBeLessThan(rms(left) / 10);
  });

  it('answers null for bytes that are not Ogg Opus and for a packet libopus refuses', async () => {
    const decode = await decoder;
    expect(decode(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(decode(oggStream(1, [{ data: new TextEncoder().encode('OpusHead'), granule: 0 }]))).toBeNull();
    /** A one-frame 20 ms CELT packet of code 3 whose padding runs past its end. */
    const overPadded = Uint8Array.of(0xfb, 0x41, 0xff, 0xff);
    const file = oggOpus({
      channelCount: 1,
      inputSampleRate: OPUS_RATE,
      preSkip: 0,
      packetSamples: PACKET_SAMPLES,
      samples: PACKET_SAMPLES,
      packets: [overPadded],
      serial: 1,
      vendor: 'test',
    });
    expect(decode(file)).toBeNull();
  });
});
