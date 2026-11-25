import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { loadOggOpusEncoder, type OggOpusEncoder } from '@open-northland/formats/audio/opus';

/** The libopus WebAssembly build every encoder of the game runs, Node and browser alike. */
const OPUS_WASM = '@evan/opus/wasm/simd.wasm';

let encoder: Promise<OggOpusEncoder> | undefined;

/** The Ogg Opus encoder the stages share, instantiated on the first call. */
export function pipelineOpus(): Promise<OggOpusEncoder> {
  encoder ??= readFile(createRequire(import.meta.url).resolve(OPUS_WASM)).then(loadOggOpusEncoder);
  return encoder;
}
