import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadOggOpusEncoder, type OggOpusEncoder } from '@open-northland/formats/audio/opus';

let encoder: Promise<OggOpusEncoder> | undefined;

/** The Ogg Opus encoder as a Node caller supplies it: the installed package's WebAssembly build. */
export function testOpus(): Promise<OggOpusEncoder> {
  encoder ??= loadOggOpusEncoder(
    readFileSync(createRequire(import.meta.url).resolve('@evan/opus/wasm/simd.wasm')),
  );
  return encoder;
}
