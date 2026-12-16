/// <reference types="vite/client" />
// Vite resolves only a literal specifier here: the formats package's `OGG_OPUS_WASM`.
import opusWasmUrl from '@evan/opus/wasm/simd.wasm?url';
import { bundledWasm } from '@open-northland/content/bundled-wasm';
import { lazyOggOpusEncoder } from '@open-northland/formats/audio/opus';
import { browserPicture } from './picture.js';
import { serveUploads, type UploadWorkerPort } from './serve.js';

serveUploads(globalThis as unknown as UploadWorkerPort, {
  opus: lazyOggOpusEncoder(() => bundledWasm(opusWasmUrl, 'Recording encoder is unavailable')),
  picture: browserPicture,
});
