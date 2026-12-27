import { LocalImportError } from '@open-northland/content/local-import/client';
import { pickedBytes } from '@open-northland/content/local-import/picked-bytes';
import type { MapRarZip } from '@open-northland/map-import/map-rar';

/** What the worker answers its one RAR with; `failed` when the decoder did not start. */
export type MapRarAnswer = MapRarZip | { readonly failed: string };

/**
 * The map of the RAR `file` as a zip (`mapRarZip`), decoded in a worker of its own: ending it is what
 * frees the decoder's memory, and what stops a decode once `signal` aborts.
 */
export async function openMapRar(file: Blob, signal: AbortSignal): Promise<MapRarZip> {
  const rar = await pickedBytes(file);
  signal.throwIfAborted();
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let abort = (): void => undefined;
  try {
    return await new Promise<MapRarZip>((resolve, reject) => {
      const failed = (message: string): void => reject(new LocalImportError('worker-failed', message));
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort);
      worker.onmessage = ({ data }: MessageEvent<MapRarAnswer>) =>
        'failed' in data ? failed(data.failed) : resolve(data);
      worker.onerror = (event) => failed(event.message || 'The RAR worker failed');
      worker.onmessageerror = () => failed("The RAR worker's answer could not be read");
      worker.postMessage(rar, [rar.buffer]);
    });
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}
