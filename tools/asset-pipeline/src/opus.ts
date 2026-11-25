import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { lazyOggOpusEncoder, OGG_OPUS_WASM } from '@open-northland/formats/audio/opus';

/** The Ogg Opus encoder the stages share. */
export const pipelineOpus = lazyOggOpusEncoder(() =>
  readFile(createRequire(import.meta.url).resolve(OGG_OPUS_WASM)),
);
