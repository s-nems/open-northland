import { type Asset, assetShareOf, type MapAssetFile } from '@open-northland/map-format';
import type { MapTransferDocuments } from './documents.js';
import {
  type EnvelopeMeasure,
  measureRoomEnvelope,
  type WrittenEnvelope,
  writeRoomEnvelope,
} from './envelope.js';

/** Writes room envelopes: the one a room sends, and the measure of one for the editor to show. */
export interface EnvelopeWriter {
  /** The envelope a room sends, as `writeRoomEnvelope` writes it. */
  write(
    mapId: string,
    documents: MapTransferDocuments,
    listing: readonly Asset[],
    files: ReadonlyMap<string, MapAssetFile> | null,
  ): Promise<WrittenEnvelope>;
  /** What a room would send for `documents` and the `files` of `listing` the editor holds, as
   *  `measureRoomEnvelope` measures it; null when it could not be measured. */
  measure(
    mapId: string,
    documents: MapTransferDocuments,
    listing: readonly Asset[],
    files: ReadonlyMap<string, MapAssetFile>,
  ): Promise<EnvelopeMeasure | null>;
  dispose(): void;
}

/** What a measure reads of `files`: every file but the films, and which films are held, whose bytes
 *  only their listed size stands for. */
function measured(files: ReadonlyMap<string, MapAssetFile>): {
  readonly files: ReadonlyMap<string, MapAssetFile>;
  readonly heldFilms: ReadonlySet<string>;
} {
  const others = new Map<string, MapAssetFile>();
  const heldFilms = new Set<string>();
  for (const [id, file] of files) {
    if (assetShareOf(file.type) === 'films') heldFilms.add(id);
    else others.set(id, file);
  }
  return { files: others, heldFilms };
}

/** Writes on the calling thread. */
export const IN_THREAD_ENVELOPES: EnvelopeWriter = {
  write: writeRoomEnvelope,
  measure: (mapId, documents, listing, files) => {
    const read = measured(files);
    return measureRoomEnvelope(mapId, documents, listing, read.files, read.heldFilms);
  },
  dispose: () => {},
};

/** One job the worker runs, and its answer; a write's gzip comes back transferred. */
export type EnvelopeRequest = {
  readonly id: number;
  readonly mapId: string;
  readonly documents: MapTransferDocuments;
  readonly listing: readonly Asset[];
} & (
  | {
      readonly kind: 'measure';
      readonly files: ReadonlyMap<string, MapAssetFile>;
      readonly heldFilms: readonly string[];
    }
  | { readonly kind: 'write'; readonly files: ReadonlyMap<string, MapAssetFile> | null }
);
export type EnvelopeResponse =
  | { readonly id: number; readonly kind: 'measured'; readonly measure: EnvelopeMeasure | null }
  | { readonly id: number; readonly kind: 'written'; readonly envelope: WrittenEnvelope }
  | { readonly id: number; readonly kind: 'failed'; readonly error: string };
type Settle = (response: EnvelopeResponse | null) => void;
type Job = EnvelopeRequest extends infer Request
  ? Request extends unknown
    ? Omit<Request, 'id'>
    : never
  : never;

/**
 * Writes in a worker, off the page's thread: with a map's files at their cap a write is seconds of
 * work. The worker starts on the first job; one that fails answers its open jobs as failed and the
 * next job starts another. A measure posts no film's bytes.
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
    async measure(mapId, documents, listing, files) {
      const read = measured(files);
      const job = { mapId, documents, listing, files: read.files, heldFilms: [...read.heldFilms] };
      const answer = await run({ kind: 'measure', ...job });
      return answer?.kind === 'measured' ? answer.measure : null;
    },
    dispose: stop,
  };
}
