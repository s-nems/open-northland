import type { createDesktopMapStore } from './store.js';
import type { DesktopVersionStore } from './versions.js';

interface Stores {
  readonly maps: ReturnType<typeof createDesktopMapStore>;
  readonly versions: DesktopVersionStore;
}

/** The slice of Electron's `MessagePortMain` the store is served on. */
export interface MapPort {
  on(event: 'message', listener: (event: { readonly data: unknown }) => void): unknown;
  postMessage(message: unknown): void;
  start(): void;
}

/** The store calls a port serves, each with the arguments its IPC channel takes; the store checks
 *  every one of them. */
const CALLS: Readonly<Record<string, (stores: Stores, args: readonly unknown[]) => Promise<unknown>>> = {
  list: ({ maps }) => maps.list(),
  readMap: ({ maps }, [mapId]) => maps.readMap(mapId),
  readFile: ({ maps }, [mapId, suffix]) => maps.readFile(mapId, suffix),
  readSource: ({ maps }, [entryId]) => maps.readSource(entryId),
  commit: ({ maps }, [drop, put, sources]) => maps.commit(drop, put, sources),
  listVersions: ({ versions }, [mapId]) => versions.listVersions(mapId),
  putVersion: ({ versions }, [mapId, kind, zip, madeAt]) => versions.putVersion(mapId, kind, zip, madeAt),
  readVersion: ({ versions }, [mapId, name]) => versions.readVersion(mapId, name),
  removeVersion: ({ versions }, [mapId, name]) => versions.removeVersion(mapId, name),
};

/**
 * Serves the map store and the versions on a port a page handed over for one of its workers. A request is
 * `{ id, call, args }`; the answer carries the same `id` with `value`, or with the `error` message of
 * a refused or failed call. Anything else is dropped unanswered. A write that arrives here passes the
 * store's own queue and revision check, like one over IPC.
 */
export function serveMapPort(port: MapPort, stores: Stores): void {
  port.on('message', ({ data }) => {
    if (typeof data !== 'object' || data === null) return;
    const { id, call, args } = data as Record<string, unknown>;
    if (typeof id !== 'number' || typeof call !== 'string' || !Array.isArray(args)) return;
    const run = Object.hasOwn(CALLS, call) ? CALLS[call] : undefined;
    // The store refuses a bad argument by throwing before its queue.
    new Promise((resolve) => {
      if (run === undefined) throw new Error('Unknown map store call');
      resolve(run(stores, args));
    }).then(
      (value) => port.postMessage({ id, value }),
      (error: unknown) =>
        port.postMessage({ id, error: error instanceof Error ? error.message : String(error) }),
    );
  });
  port.start();
}
