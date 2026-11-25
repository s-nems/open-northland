/// <reference types="vite/client" />
// Vite resolves only a literal specifier here: the formats package's `OGG_OPUS_WASM`.
import opusWasmUrl from '@evan/opus/wasm/simd.wasm?url';
import unrarWasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url';
import { type ImportWorkerPort, serveLocalImport } from './serve.js';

/** A WebAssembly binary bundled beside the worker, or `unavailable` as the reason it is not. */
async function bundledWasm(url: string, unavailable: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(unavailable);
  return response.arrayBuffer();
}

serveLocalImport(globalThis as unknown as ImportWorkerPort, {
  unrar: () => bundledWasm(unrarWasmUrl, 'Map archive decoder is unavailable'),
  opus: () => bundledWasm(opusWasmUrl, 'Recording encoder is unavailable'),
});
