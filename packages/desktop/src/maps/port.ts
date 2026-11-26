import type { createDesktopMapStore } from './store.js';

type MapStore = ReturnType<typeof createDesktopMapStore>;

/** The slice of Electron's `MessagePortMain` the store is served on. */
export interface MapPort {
  on(event: 'message', listener: (event: { readonly data: unknown }) => void): unknown;
  postMessage(message: unknown): void;
  start(): void;
}

/** The store calls a port serves, each with the arguments its IPC channel takes; the store checks
 *  every one of them. */
const CALLS: Readonly<Record<string, (store: MapStore, args: readonly unknown[]) => Promise<unknown>>> = {
  list: (store) => store.list(),
  readMap: (store, [mapId]) => store.readMap(mapId),
  readFile: (store, [mapId, suffix]) => store.readFile(mapId, suffix),
  readSource: (store, [entryId]) => store.readSource(entryId),
  commit: (store, [drop, put, sources]) => store.commit(drop, put, sources),
};

/**
 * Serves `store` on a port a page handed over for one of its workers. A request is
 * `{ id, call, args }`; the answer carries the same `id` with `value`, or with the `error` message of
 * a refused or failed call. Anything else is dropped unanswered. A write that arrives here passes the
 * store's own queue and revision check, like one over IPC.
 */
export function serveMapPort(port: MapPort, store: MapStore): void {
  port.on('message', ({ data }) => {
    if (typeof data !== 'object' || data === null) return;
    const { id, call, args } = data as Record<string, unknown>;
    if (typeof id !== 'number' || typeof call !== 'string' || !Array.isArray(args)) return;
    const run = Object.hasOwn(CALLS, call) ? CALLS[call] : undefined;
    // The store refuses a bad argument by throwing before its queue.
    new Promise((resolve) => {
      if (run === undefined) throw new Error('Unknown map store call');
      resolve(run(store, args));
    }).then(
      (value) => port.postMessage({ id, value }),
      (error: unknown) =>
        port.postMessage({ id, error: error instanceof Error ? error.message : String(error) }),
    );
  });
  port.start();
}
