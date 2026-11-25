/// <reference types="vite/client" />
// Vite resolves only a literal specifier here: the formats package's `OGG_OPUS_WASM`.
import opusWasmUrl from '@evan/opus/wasm/simd.wasm?url';
import unrarWasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url';
import { bundledWasm } from '../bundled-wasm.js';
import { type ImportWorkerPort, serveLocalImport } from './serve.js';

serveLocalImport(globalThis as unknown as ImportWorkerPort, {
  unrar: () => bundledWasm(unrarWasmUrl, 'Map archive decoder is unavailable'),
  opus: () => bundledWasm(opusWasmUrl, 'Recording encoder is unavailable'),
});
