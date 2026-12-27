/// <reference types="vite/client" />
import { bundledWasm } from '@open-northland/content/bundled-wasm';
import unrarWasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url';
import { workerMapStore } from '../save/platform-store.js';
import { type LibraryPort, serveLibrary } from './serve.js';

const now = (): number => Date.now();

serveLibrary(globalThis as unknown as LibraryPort, {
  open: (desktop) => workerMapStore(desktop, now),
  now,
  unrarWasm: () => bundledWasm(unrarWasmUrl, 'Map archive decoder is unavailable'),
});
