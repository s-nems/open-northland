import { MAX_OPUS_PACKET_SAMPLES, OPUS_RATE, oggOpus, readOggOpus } from './ogg-opus.js';
import { toInt16 } from './pcm.js';
import { resample } from './resample.js';

/** PCM channels at `sampleRate` encoded to one Ogg Opus file at `bitrate` bits per second. */
export type OggOpusEncoder = (
  channels: readonly Float32Array[],
  sampleRate: number,
  bitrate: number,
) => Uint8Array;

/** The module specifier of the libopus WebAssembly build every encoder of the game loads. A Vite
 *  `?url` import has to spell it out instead. */
export const OGG_OPUS_WASM = '@evan/opus/wasm/simd.wasm';

/** The same library built without WebAssembly SIMD, for the decoder: it serves browsers too old to
 *  decode Ogg Opus themselves, some of which run no SIMD. A Vite `?url` import spells it out too. */
export const OGG_OPUS_DECODER_WASM = '@evan/opus/wasm/opus.wasm';
/** 20 ms packets, libopus's recommended frame size for stored audio. */
const PACKET_SAMPLES = 960;
/** libopus's slowest, best encoder search. */
const COMPLEXITY = 10;
/** Encoder CTL request numbers and the general-audio application (libopus `opus_defines.h`). */
const SET_BITRATE = 4002;
const SET_COMPLEXITY = 4010;
const GET_LOOKAHEAD = 4027;
const APPLICATION_AUDIO = 2049;
/** Every file is its own single-stream Ogg file, so one fixed serial keeps the bytes stable. */
const OGG_SERIAL = 0x4f4e5344;
const VENDOR = 'Open Northland';
/** The scratch the build's own binding keeps: room for one packet and one frame of 16-bit PCM. */
const PACKET_BYTES = 2 ** 13;
const PCM_BYTES = 2 ** 15;
const MAX_CHANNELS = 2;

/** What the `@evan/opus` WebAssembly build exports to its own binding. */
interface Libopus {
  readonly memory: WebAssembly.Memory;
  malloc(bytes: number): number;
  free(pointer: number): void;
  opus_strerror(code: number): number;
  opus_encoder_get_size(channels: number): number;
  opus_encoder_init(encoder: number, rate: number, channels: number, application: number): number;
  opus_encoder_ctl_get(encoder: number, request: number): number;
  opus_encoder_ctl_set(encoder: number, request: number, value: number): number;
  opus_encode(encoder: number, pcm: number, frames: number, packet: number, maxBytes: number): number;
  opus_decoder_get_size(channels: number): number;
  opus_decoder_init(decoder: number, rate: number, channels: number): number;
  opus_decode(
    decoder: number,
    packet: number,
    length: number,
    pcm: number,
    maxFrames: number,
    decodeFec: number,
  ): number;
}

/** The imports the build declares; it calls none of them while encoding or decoding. */
const IMPORTS: WebAssembly.Imports = {
  wasi_snapshot_preview1: { fd_seek() {}, fd_write() {}, fd_close() {}, proc_exit() {} },
  env: { emscripten_notify_memory_growth() {} },
};

/**
 * libopus from `wasm`, the `@evan/opus` WebAssembly build (`simd.wasm`), which Node and a browser run
 * alike; the package's own entries read the file with Node's `fs`, so every caller hands its bytes
 * over instead. A clip at 48 kHz encodes to the same bytes everywhere; one at another rate only
 * within one engine family, since the resampler's filter calls `Math.sin`, whose last bits an engine
 * may round its own way.
 */
export async function loadOggOpusEncoder(wasm: BufferSource): Promise<OggOpusEncoder> {
  const { instance } = await WebAssembly.instantiate(wasm, IMPORTS);
  const lib = instance.exports as unknown as Libopus;
  const packet = lib.malloc(PACKET_BYTES);
  const pcm = lib.malloc(PCM_BYTES);
  const check = (code: number): number => {
    if (code < 0) throw new Error(`opus: ${cString(lib.memory, lib.opus_strerror(code))}`);
    return code;
  };
  return (channels, sampleRate, bitrate) => {
    const channelCount = channels.length;
    if (channelCount < 1 || channelCount > MAX_CHANNELS) throw new Error(`opus: ${channelCount} channels`);
    const resampled = channels.map((channel) => toInt16(resample(channel, sampleRate, OPUS_RATE)));
    const samples = resampled[0]?.length ?? 0;
    const encoder = lib.malloc(lib.opus_encoder_get_size(channelCount));
    try {
      check(lib.opus_encoder_init(encoder, OPUS_RATE, channelCount, APPLICATION_AUDIO));
      check(lib.opus_encoder_ctl_set(encoder, SET_BITRATE, bitrate));
      check(lib.opus_encoder_ctl_set(encoder, SET_COMPLEXITY, COMPLEXITY));
      const preSkip = lib.opus_encoder_ctl_get(encoder, GET_LOOKAHEAD);
      // The lookahead delays the decoded signal, so the input runs on in silence until it is flushed.
      const packetCount = Math.ceil((preSkip + samples) / PACKET_SAMPLES);
      const frame = new Int16Array(PACKET_SAMPLES * channelCount);
      const packets: Uint8Array[] = [];
      for (let p = 0; p < packetCount; p++) {
        frame.fill(0);
        const start = p * PACKET_SAMPLES;
        for (let i = 0; i < PACKET_SAMPLES && start + i < samples; i++)
          for (let c = 0; c < channelCount; c++) frame[i * channelCount + c] = resampled[c]?.[start + i] ?? 0;
        // The memory may grow inside a call, so each view is taken fresh.
        new Int16Array(lib.memory.buffer, pcm, frame.length).set(frame);
        const length = check(lib.opus_encode(encoder, pcm, PACKET_SAMPLES, packet, PACKET_BYTES));
        packets.push(new Uint8Array(lib.memory.buffer, packet, length).slice());
      }
      return oggOpus({
        channelCount,
        inputSampleRate: sampleRate,
        preSkip,
        packetSamples: PACKET_SAMPLES,
        samples,
        packets,
        serial: OGG_SERIAL,
        vendor: VENDOR,
      });
    } finally {
      lib.free(encoder);
    }
  };
}

/** An encoder from the build `wasm` reads, instantiated on the first call and shared after. */
export function lazyOggOpusEncoder(wasm: () => Promise<BufferSource>): () => Promise<OggOpusEncoder> {
  let encoder: Promise<OggOpusEncoder> | undefined;
  return () => {
    encoder ??= wasm().then(loadOggOpusEncoder);
    return encoder;
  };
}

/** An Ogg Opus file's channels at 48 kHz, its pre-skip dropped and its end trimmed. */
export interface DecodedOggOpus {
  readonly channels: readonly Float32Array[];
  readonly sampleRate: number;
}

/** `bytes` decoded, or null where `readOggOpus` refuses them or libopus a packet. */
export type OggOpusDecoder = (bytes: Uint8Array) => DecodedOggOpus | null;

/** 16-bit PCM full scale. */
const INT16_SCALE = 2 ** 15;
/** `opus_decode` decodes a lost packet's forward error correction only when asked; a file loses none. */
const NO_FEC = 0;

/**
 * An Ogg Opus decoder over libopus from `wasm`, an `@evan/opus` WebAssembly build. It decodes each
 * audio packet in turn, drops the pre-skip, trims the end at the last page's granule position as RFC
 * 7845 section 4 asks (never past what the packets decoded to) and applies the head's output gain.
 */
export async function loadOggOpusDecoder(wasm: BufferSource): Promise<OggOpusDecoder> {
  const { instance } = await WebAssembly.instantiate(wasm, IMPORTS);
  const lib = instance.exports as unknown as Libopus;
  return (bytes) => {
    const stream = readOggOpus(bytes);
    if (stream === null) return null;
    const channelCount = stream.channels;
    const largest = stream.packets.reduce((most, packet) => Math.max(most, packet.length), 1);
    const decoder = lib.malloc(lib.opus_decoder_get_size(channelCount));
    const packet = lib.malloc(largest);
    const pcm = lib.malloc(MAX_OPUS_PACKET_SAMPLES * channelCount * Int16Array.BYTES_PER_ELEMENT);
    try {
      if (lib.opus_decoder_init(decoder, OPUS_RATE, channelCount) < 0) return null;
      const chunks: Int16Array[] = [];
      let decoded = 0;
      for (const data of stream.packets) {
        // The memory may grow inside a call, so each view is taken fresh.
        new Uint8Array(lib.memory.buffer, packet, data.length).set(data);
        const frames = lib.opus_decode(decoder, packet, data.length, pcm, MAX_OPUS_PACKET_SAMPLES, NO_FEC);
        if (frames < 0) return null;
        chunks.push(new Int16Array(lib.memory.buffer, pcm, frames * channelCount).slice());
        decoded += frames;
      }
      const start = stream.preSkip;
      const end = Math.max(start, Math.min(decoded, stream.endGranule));
      const scale = 10 ** (stream.outputGainDb / 20) / INT16_SCALE;
      const channels = Array.from({ length: channelCount }, () => new Float32Array(end - start));
      let frame = 0;
      for (const chunk of chunks) {
        const frames = chunk.length / channelCount;
        for (let i = Math.max(0, start - frame); i < frames && frame + i < end; i++)
          for (let c = 0; c < channelCount; c++) {
            const out = channels[c];
            if (out !== undefined) out[frame + i - start] = (chunk[i * channelCount + c] ?? 0) * scale;
          }
        frame += frames;
      }
      return { channels, sampleRate: OPUS_RATE };
    } finally {
      lib.free(pcm);
      lib.free(packet);
      lib.free(decoder);
    }
  };
}

/** The NUL-terminated ASCII text at `pointer`. */
function cString(memory: WebAssembly.Memory, pointer: number): string {
  const bytes = new Uint8Array(memory.buffer, pointer);
  const end = bytes.indexOf(0);
  return String.fromCharCode(...bytes.subarray(0, Math.max(end, 0)));
}
