/// <reference types="vite/client" />
import { bundledWasm } from '@open-northland/content/bundled-wasm';
import { mapRarZip } from '@open-northland/map-import/map-rar';
import unrarWasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url';
import type { MapRarAnswer } from './open.js';

interface MapRarPort {
  postMessage(answer: MapRarAnswer, transfer?: Transferable[]): void;
  onmessage: ((event: { readonly data: Uint8Array }) => void) | null;
}

const port = globalThis as unknown as MapRarPort;

async function answer(rar: Uint8Array): Promise<void> {
  try {
    const wasm = await bundledWasm(unrarWasmUrl, 'Map archive decoder is unavailable');
    const read = await mapRarZip(rar, wasm);
    port.postMessage(read, read.ok ? [read.zip.buffer] : []);
  } catch (error) {
    port.postMessage({ failed: error instanceof Error ? error.message : String(error) });
  }
}

port.onmessage = ({ data }) => void answer(data);
