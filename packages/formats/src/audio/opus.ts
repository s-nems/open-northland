import { oggOpus } from './ogg-opus.js';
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

/** Opus codes 48 kHz audio; other rates are resampled up to it. */
const OPUS_RATE = 48000;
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
}

/** The imports the build declares; it calls none of them while encoding. */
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

/** The NUL-terminated ASCII text at `pointer`. */
function cString(memory: WebAssembly.Memory, pointer: number): string {
  const bytes = new Uint8Array(memory.buffer, pointer);
  const end = bytes.indexOf(0);
  return String.fromCharCode(...bytes.subarray(0, Math.max(end, 0)));
}
