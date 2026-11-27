import type { LoweringRows, MapContentNames } from '@open-northland/data/map-format';
import type { CopyStamp } from '@open-northland/editor/io';
import type { CopyFailure, LibraryRequest, LibraryResponse } from './protocol.js';

/** The page's end of the library worker. */
export interface LibraryLink {
  post(request: LibraryRequest, transfer?: Transferable[]): void;
  /** `receive` takes each answer; `failed` is told once when the worker died. */
  listen(receive: (response: LibraryResponse) => void, failed: (error: Error) => void): void;
  close(): void;
}

/** How a copy ended: stored under its new id, or refused with the reason. */
export type CopyOutcome =
  | { readonly copied: true; readonly mapId: string }
  | { readonly copied: false; readonly failure: CopyFailure };

export interface MapCopierDeps {
  readonly connect: () => LibraryLink;
  readonly content: LoweringRows;
  readonly names: MapContentNames;
  /** The shell's map store for the worker on desktop; null in a browser. */
  readonly desktopPort: () => MessagePort | null;
  /** A new store revision, a UUID. */
  readonly revision: () => string;
}

/** The library's copies of its maps, made in a worker started at the first one. */
export interface MapCopier {
  /** Stores map `mapId`, as the list showed it at store revision `revision`, as the new map `copy`. */
  copy(mapId: string, revision: string, copy: CopyStamp): Promise<CopyOutcome>;
  dispose(): void;
}

export function createMapCopier(deps: MapCopierDeps): MapCopier {
  let link: LibraryLink | null = null;
  let nextId = 0;
  const pending = new Map<number, (outcome: CopyOutcome) => void>();
  const connected = (): LibraryLink => {
    if (link !== null) return link;
    const opened = deps.connect();
    link = opened;
    opened.listen(
      (response) => {
        const settle = pending.get(response.id);
        pending.delete(response.id);
        settle?.(
          response.kind === 'copied'
            ? { copied: true, mapId: response.mapId }
            : { copied: false, failure: response.failure },
        );
      },
      (error) => {
        // The next copy starts another worker.
        if (link === opened) link = null;
        opened.close();
        for (const settle of pending.values())
          settle({ copied: false, failure: { kind: 'failed', message: error.message } });
        pending.clear();
      },
    );
    const desktop = deps.desktopPort();
    opened.post(
      { kind: 'open', content: deps.content, names: deps.names, desktop },
      desktop === null ? [] : [desktop],
    );
    return opened;
  };
  return {
    copy(mapId, revision, copy) {
      const id = nextId++;
      return new Promise((resolve) => {
        pending.set(id, resolve);
        try {
          connected().post({ kind: 'copy', id, mapId, revision, copy, storeRevision: deps.revision() });
        } catch (error) {
          pending.delete(id);
          resolve({
            copied: false,
            failure: { kind: 'failed', message: error instanceof Error ? error.message : String(error) },
          });
        }
      });
    },
    dispose() {
      link?.close();
      link = null;
    },
  };
}

/** A library worker of this page. */
export function workerLibraryLink(): LibraryLink {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  return {
    post: (request, transfer = []) => worker.postMessage(request, transfer),
    listen(receive, failed) {
      worker.onmessage = (event: MessageEvent<LibraryResponse>) => receive(event.data);
      worker.onerror = (event) => failed(new Error(event.message || 'The library worker failed'));
      worker.onmessageerror = () => failed(new Error('A library answer could not be read'));
    },
    close: () => worker.terminate(),
  };
}
