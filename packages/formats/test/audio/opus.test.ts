import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Decoder } from '@evan/opus/wasm/index.mjs';
import { describe, expect, it } from 'vitest';
import { lazyOggOpusEncoder, OGG_OPUS_WASM } from '../../src/audio/opus.js';

const encoder = lazyOggOpusEncoder(() => readFile(createRequire(import.meta.url).resolve(OGG_OPUS_WASM)));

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
