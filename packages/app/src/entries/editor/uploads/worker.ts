/// <reference types="vite/client" />
// Vite resolves only a literal specifier here: the formats package's `OGG_OPUS_WASM`.
import opusWasmUrl from '@evan/opus/wasm/simd.wasm?url';
import { lazyOggOpusEncoder } from '@open-northland/formats/audio/opus';
import { bundledWasm } from '../../../content/bundled-wasm.js';
import { browserPicture } from './picture.js';
import { serveUploads, type UploadWorkerPort } from './serve.js';

serveUploads(globalThis as unknown as UploadWorkerPort, {
  opus: lazyOggOpusEncoder(() => bundledWasm(opusWasmUrl, 'Recording encoder is unavailable')),
  picture: browserPicture,
});
