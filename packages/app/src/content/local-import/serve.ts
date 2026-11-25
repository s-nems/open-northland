import { loadOggOpusEncoder, type OggOpusEncoder } from '@open-northland/formats/audio/opus';
import { MapImportError } from '@open-northland/map-import';
import { prepareLocalImport } from './convert.js';
import type { LocalImportRequest, LocalImportResponse } from './protocol.js';

export interface ImportWorkerPort {
  postMessage(message: LocalImportResponse, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<LocalImportRequest>) => void): void;
}

/** The WebAssembly binaries an import may need, each fetched only once a map needs it. */
export interface ImportWasm {
  /** The RAR decoder's. */
  readonly unrar: () => Promise<ArrayBuffer>;
  /** The recording encoder's. */
  readonly opus: () => Promise<ArrayBuffer>;
}

/** One import per worker. Terminating the worker cancels synchronous decoders as well as reads. */
export function serveLocalImport(port: ImportWorkerPort, wasm: ImportWasm): void {
  let encoder: Promise<OggOpusEncoder> | undefined;
  const opus = (): Promise<OggOpusEncoder> => (encoder ??= wasm.opus().then(loadOggOpusEncoder));
  let running = false;
  port.addEventListener('message', (event) => {
    if (running) return;
    running = true;
    void (async () => {
      try {
        const result = await prepareLocalImport(event.data.input, {
          ...event.data,
          unrarWasm: wasm.unrar,
          opus,
          onProgress: (progress) => port.postMessage({ kind: 'progress', progress }),
        });
        const transfer: Transferable[] = [];
        for (const map of result.maps)
          for (const bytes of map.files.values())
            if (bytes.buffer instanceof ArrayBuffer && !transfer.includes(bytes.buffer))
              transfer.push(bytes.buffer);
        port.postMessage({ kind: 'ready', result }, transfer);
      } catch (error) {
        port.postMessage({
          kind: 'failed',
          failure: error instanceof MapImportError ? error.kind : 'read-failed',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    })();
  });
}
