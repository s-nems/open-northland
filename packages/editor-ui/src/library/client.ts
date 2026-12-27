import type { ConversionNotes } from '@open-northland/editor/check';
import type { CopyStamp, SaveStamp } from '@open-northland/editor/io';
import type { LoweringRows, MapContentNames, MetaDocument } from '@open-northland/map-format';
import type { ZipExport } from '../map-file/refusal.js';
import type { MapLoad } from '../save/documents.js';
import type { RestoreFailure } from '../versions/restore.js';
import type {
  ConvertedFiles,
  CopyFailure,
  HeldMap,
  ImportedMap,
  ImportFailure,
  ImportWay,
  LibraryRequest,
  LibraryResponse,
} from './protocol.js';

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

/** How a read of a map's file ended: the map the library took, a map it holds under the file's id
 *  that the author is asked about first, or why it took none. */
export type ImportOutcome =
  | { readonly kind: 'imported'; readonly map: ImportedMap }
  | { readonly kind: 'held'; readonly held: HeldMap }
  | { readonly kind: 'refused'; readonly failure: ImportFailure };

/** How storing a converted map ended: the map the library took with its conversion's notes, or why it
 *  took none. */
export type ConvertedOutcome =
  | { readonly imported: true; readonly map: ImportedMap; readonly notes: ConversionNotes }
  | { readonly imported: false; readonly failure: ImportFailure };

/** How a restore of a version ended: the version is the map's working copy, the map as it was before
 *  kept as its automatic version `before`, or why it is not. */
export type RestoreOutcome =
  | { readonly restored: true; readonly before: string }
  | { readonly restored: false; readonly failure: RestoreFailure };

export interface LibraryClientDeps {
  readonly connect: () => LibraryLink;
  readonly content: LoweringRows;
  readonly names: MapContentNames;
  /** The shell's map store for the worker on desktop; null in a browser. */
  readonly desktopPort: () => MessagePort | null;
  /** A new store revision, a UUID. */
  readonly revision: () => string;
}

/** The library's work off the page's thread: opening a map it holds, copying one, writing one to a
 *  zip and reading one from a zip, in a worker started at the first request. */
export interface LibraryClient {
  /** The documents and asset files of library map `mapId`, read and checked in the worker; the lanes
   *  arrive transferred, so the page decodes nothing. */
  load(mapId: string): Promise<MapLoad>;
  /** Stores map `mapId`, as the list showed it at store revision `revision`, as the new map `copy`. */
  copy(mapId: string, revision: string, copy: CopyStamp): Promise<CopyOutcome>;
  /** Library map `mapId` as one zip, as the store holds it; a failure when the library holds it no
   *  more. */
  exportZip(mapId: string): Promise<ZipExport>;
  /** The stored files of map `mapId`, whose record this build does not read, as one zip as they are;
   *  a failure when the store keeps no such record or no file of it. */
  exportKeptZip(mapId: string): Promise<ZipExport>;
  /** Reads the map of `file`, a zip or a RAR, into the library the `way` given; as a copy it is the new
   *  map `copy`, its title clear of `taken`. */
  importZip(
    file: Blob,
    way: ImportWay,
    copy: CopyStamp,
    taken: readonly MetaDocument['title'][],
  ): Promise<ImportOutcome>;
  /** Stores the converted map `converted` as the new map `copy`, its title clear of `taken`; its
   *  buffers move to the worker. */
  importConverted(
    converted: ConvertedFiles,
    copy: CopyStamp,
    taken: readonly MetaDocument['title'][],
  ): Promise<ConvertedOutcome>;
  /** Makes version `name` of library map `mapId` its working copy, stamped `stamp`
   *  (`restoreVersion`). */
  restoreVersion(mapId: string, name: string, stamp: SaveStamp): Promise<RestoreOutcome>;
  dispose(): void;
}

/** What a request posted and not yet answered settles with. */
type Settle = (response: LibraryResponse | Error) => void;

export function createLibraryClient(deps: LibraryClientDeps): LibraryClient {
  let link: LibraryLink | null = null;
  let nextId = 0;
  const pending = new Map<number, Settle>();
  const connected = (): LibraryLink => {
    if (link !== null) return link;
    const opened = deps.connect();
    opened.listen(
      (response) => {
        const settle = pending.get(response.id);
        pending.delete(response.id);
        settle?.(response);
      },
      (error) => {
        // The next request starts another worker.
        if (link === opened) link = null;
        opened.close();
        for (const settle of pending.values()) settle(error);
        pending.clear();
      },
    );
    const desktop = deps.desktopPort();
    try {
      opened.post(
        { kind: 'open', content: deps.content, names: deps.names, desktop },
        desktop === null ? [] : [desktop],
      );
    } catch (error) {
      // A worker that never opened the library answers nothing: the next request starts another.
      opened.close();
      throw error;
    }
    link = opened;
    return opened;
  };
  const ask = (
    request: (id: number) => LibraryRequest,
    transfer: Transferable[] = [],
  ): Promise<LibraryResponse | Error> => {
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      try {
        connected().post(request(id), transfer);
      } catch (error) {
        pending.delete(id);
        resolve(error instanceof Error ? error : new Error(String(error)));
      }
    });
  };
  return {
    async load(mapId) {
      const response = await ask((id) => ({ kind: 'load', id, mapId }));
      if (response instanceof Error) throw response;
      if (response.kind !== 'loaded')
        throw new Error(`the library worker answered a load with ${response.kind}`);
      return response.load;
    },
    async copy(mapId, revision, copy) {
      const response = await ask((id) => ({
        kind: 'copy',
        id,
        mapId,
        revision,
        copy,
        storeRevision: deps.revision(),
      }));
      if (response instanceof Error)
        return { copied: false, failure: { kind: 'failed', message: response.message } };
      if (response.kind === 'copied') return { copied: true, mapId: response.mapId };
      if (response.kind === 'refused') return { copied: false, failure: response.failure };
      return {
        copied: false,
        failure: { kind: 'failed', message: `the library worker answered ${response.kind}` },
      };
    },
    async exportZip(mapId) {
      const response = await ask((id) => ({ kind: 'export', id, mapId }));
      if (response instanceof Error) return { kind: 'failed' };
      if (response.kind === 'exported') return { kind: 'zip', zip: response.zip };
      if (response.kind === 'notExported' && response.missing !== null)
        return { kind: 'missing', file: response.missing };
      return { kind: 'failed' };
    },
    async exportKeptZip(mapId) {
      const response = await ask((id) => ({ kind: 'exportKept', id, mapId }));
      return response instanceof Error || response.kind !== 'exported'
        ? { kind: 'failed' }
        : { kind: 'zip', zip: response.zip };
    },
    async importZip(file, way, copy, taken) {
      const response = await ask((id) => ({
        kind: 'import',
        id,
        file,
        way,
        copy,
        taken,
        storeRevision: deps.revision(),
      }));
      const failed = (message: string): ImportOutcome => ({
        kind: 'refused',
        failure: { kind: 'failed', message },
      });
      if (response instanceof Error) return failed(response.message);
      if (response.kind === 'imported') return { kind: 'imported', map: response.map };
      if (response.kind === 'held') return { kind: 'held', held: response.held };
      if (response.kind === 'notImported') return { kind: 'refused', failure: response.failure };
      return failed(`the library worker answered ${response.kind}`);
    },
    async importConverted(converted, copy, taken) {
      const buffers = new Set<ArrayBuffer>();
      for (const bytes of converted.files.values())
        if (bytes.buffer instanceof ArrayBuffer) buffers.add(bytes.buffer);
      const response = await ask(
        (id) => ({ kind: 'importConverted', id, converted, copy, taken, storeRevision: deps.revision() }),
        [...buffers],
      );
      const failed = (message: string): ConvertedOutcome => ({
        imported: false,
        failure: { kind: 'failed', message },
      });
      if (response instanceof Error) return failed(response.message);
      if (response.kind === 'converted') return { imported: true, map: response.map, notes: response.notes };
      if (response.kind === 'notImported') return { imported: false, failure: response.failure };
      return failed(`the library worker answered ${response.kind}`);
    },
    async restoreVersion(mapId, name, stamp) {
      const response = await ask((id) => ({
        kind: 'restoreVersion',
        id,
        mapId,
        name,
        stamp,
        storeRevision: deps.revision(),
      }));
      const failed = (message: string): RestoreOutcome => ({
        restored: false,
        failure: { kind: 'failed', message },
      });
      if (response instanceof Error) return failed(response.message);
      if (response.kind === 'restored') return { restored: true, before: response.before };
      if (response.kind === 'notRestored') return { restored: false, failure: response.failure };
      return failed(`the library worker answered ${response.kind}`);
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
