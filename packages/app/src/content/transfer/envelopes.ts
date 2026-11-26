import type { Asset, MapAssetFile } from '@open-northland/data/map-format';
import type { MapTransferDocuments } from './documents.js';
import { mapEnvelopeBytes, type WrittenEnvelope, writeRoomEnvelope } from './envelope.js';

/** Writes room envelopes: the one a room sends, and the size of one for the editor to show. */
export interface EnvelopeWriter {
  /** The envelope a room sends, as `writeRoomEnvelope` writes it. */
  write(
    mapId: string,
    documents: MapTransferDocuments,
    listing: readonly Asset[],
    files: ReadonlyMap<string, MapAssetFile> | null,
  ): Promise<WrittenEnvelope>;
  /** The compressed bytes of the envelope of `documents` and `files`; null when it could not be
   *  measured. */
  measure(
    mapId: string,
    documents: MapTransferDocuments,
    files: ReadonlyMap<string, MapAssetFile>,
  ): Promise<number | null>;
  dispose(): void;
}

/** Writes on the calling thread. */
export const IN_THREAD_ENVELOPES: EnvelopeWriter = {
  write: writeRoomEnvelope,
  measure: mapEnvelopeBytes,
  dispose: () => {},
};

/** One job the worker runs, and its answer; a write's gzip comes back transferred. */
export type EnvelopeRequest = {
  readonly id: number;
  readonly mapId: string;
  readonly documents: MapTransferDocuments;
} & (
  | { readonly kind: 'measure'; readonly files: ReadonlyMap<string, MapAssetFile> }
  | {
      readonly kind: 'write';
      readonly listing: readonly Asset[];
      readonly files: ReadonlyMap<string, MapAssetFile> | null;
    }
);
export type EnvelopeResponse =
  | { readonly id: number; readonly kind: 'measured'; readonly bytes: number | null }
  | { readonly id: number; readonly kind: 'written'; readonly envelope: WrittenEnvelope }
  | { readonly id: number; readonly kind: 'failed'; readonly error: string };
type Settle = (response: EnvelopeResponse | null) => void;
type Job = EnvelopeRequest extends infer Request
  ? Request extends unknown
    ? Omit<Request, 'id'>
    : never
  : never;

/**
 * Writes in a worker, off the page's thread: with a map's files at their cap a write is about a
 * second of work. The worker starts on the first job; one that fails answers its open jobs as failed
 * and the next job starts another.
 */
export function workerEnvelopes(): EnvelopeWriter {
  let worker: Worker | null = null;
  let next = 0;
  const pending = new Map<number, Settle>();
  const stop = (): void => {
    worker?.terminate();
    worker = null;
    for (const settle of pending.values()) settle(null);
    pending.clear();
  };
  const started = (): Worker => {
    if (worker !== null) return worker;
    const spawned = new Worker(new URL('./envelope-worker.ts', import.meta.url), { type: 'module' });
    spawned.onmessage = (event: MessageEvent<EnvelopeResponse>) => {
      const settle = pending.get(event.data.id);
      pending.delete(event.data.id);
      settle?.(event.data);
    };
    spawned.onerror = stop;
    spawned.onmessageerror = stop;
    worker = spawned;
    return spawned;
  };
  const run = (job: Job): Promise<EnvelopeResponse | null> =>
    new Promise((resolve) => {
      const id = next++;
      pending.set(id, resolve);
      try {
        started().postMessage({ id, ...job } satisfies EnvelopeRequest);
      } catch {
        pending.delete(id);
        resolve(null);
      }
    });
  return {
    async write(mapId, documents, listing, files) {
      const answer = await run({ kind: 'write', mapId, documents, listing, files });
      if (answer?.kind === 'written') return answer.envelope;
      throw new Error(answer?.kind === 'failed' ? answer.error : 'The envelope worker stopped');
    },
    async measure(mapId, documents, files) {
      const answer = await run({ kind: 'measure', mapId, documents, files });
      return answer?.kind === 'measured' ? answer.bytes : null;
    },
    dispose: stop,
  };
}
