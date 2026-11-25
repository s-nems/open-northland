import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { lazyOggOpusEncoder, OGG_OPUS_WASM } from '@open-northland/formats/audio/opus';
import type { RecordingMemo } from '@open-northland/map-import';

/** The Ogg Opus encoder the stages share. */
export const pipelineOpus = lazyOggOpusEncoder(() =>
  readFile(createRequire(import.meta.url).resolve(OGG_OPUS_WASM)),
);

/** The recordings the map and campaign stages share, since a run converts the whole pack in one
 *  process: a clip several maps ship converts once. */
export const pipelineRecordings: RecordingMemo = new Map();
