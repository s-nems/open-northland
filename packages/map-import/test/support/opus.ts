import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { lazyOggOpusEncoder, OGG_OPUS_WASM } from '@open-northland/formats/audio/opus';

/** The Ogg Opus encoder as a Node caller supplies it: the installed package's WebAssembly build. */
export const testOpus = lazyOggOpusEncoder(() =>
  readFile(createRequire(import.meta.url).resolve(OGG_OPUS_WASM)),
);
