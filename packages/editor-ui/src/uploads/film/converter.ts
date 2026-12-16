import type { FilmOutcome, FilmRequest, FilmResponse, FilmStep } from './protocol.js';

export interface FilmConversion {
  readonly onProgress?: (step: FilmStep, share: number) => void;
  /** Aborting it cancels the conversion, which then answers `cancelled`. */
  readonly signal?: AbortSignal;
}

/** Converts uploaded films as the map stores them, off the main thread. */
export interface FilmConverter {
  convert(file: Blob, conversion?: FilmConversion): Promise<FilmOutcome>;
  dispose(): void;
}

const FAILED: FilmOutcome = { kind: 'refused', refusal: { kind: 'failed' } };

/**
 * The page's side of film conversion. Its worker, which alone loads the media library, starts on the
 * first film and serves the session; one that fails answers its open films as failed and the next
 * film starts another. The file itself moves to the worker, which reads it as it converts.
 */
export function createFilmConverter(): FilmConverter {
  let worker: Worker | null = null;
  let next = 0;
  const pending = new Map<number, { settle(outcome: FilmOutcome): void; conversion: FilmConversion }>();

  const stop = (): void => {
    worker?.terminate();
    worker = null;
    for (const job of pending.values()) job.settle(FAILED);
    pending.clear();
  };
  const started = (): Worker => {
    if (worker !== null) return worker;
    const spawned = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    spawned.onmessage = ({ data: message }: MessageEvent<FilmResponse>) => {
      const job = pending.get(message.id);
      if (message.kind === 'progress') {
        job?.conversion.onProgress?.(message.step, message.share);
        return;
      }
      pending.delete(message.id);
      job?.settle(message.outcome);
    };
    spawned.onerror = stop;
    spawned.onmessageerror = stop;
    worker = spawned;
    return spawned;
  };

  return {
    convert(file, conversion = {}) {
      const { signal } = conversion;
      if (signal?.aborted) return Promise.resolve({ kind: 'refused', refusal: { kind: 'cancelled' } });
      return new Promise((resolve) => {
        const id = next++;
        const cancel = () => worker?.postMessage({ id, kind: 'cancel' } satisfies FilmRequest);
        signal?.addEventListener('abort', cancel, { once: true });
        const settle = (outcome: FilmOutcome) => {
          signal?.removeEventListener('abort', cancel);
          resolve(outcome);
        };
        pending.set(id, { settle, conversion });
        try {
          started().postMessage({ id, kind: 'convert', file } satisfies FilmRequest);
        } catch {
          pending.delete(id);
          settle(FAILED);
        }
      });
    },
    dispose: stop,
  };
}
