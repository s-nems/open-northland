import { mapFilePath } from '@open-northland/content/map-source/files';
import {
  holdsEditorDocument,
  InstalledMapChangedError,
  type InstalledMapRecord,
  inBin,
  MapStorageFullError,
} from '@open-northland/content/map-source/installed';
import { shownMapPicture } from '@open-northland/content/map-source/picture';
import type { ContentFetch } from '@open-northland/content/url';
import { copyAsEditorMap, saveMap } from '@open-northland/editor/io';
import { openMapModel } from '@open-northland/editor/model';
import type {
  Asset,
  LoweringRows,
  MapAssetFile,
  MapContentNames,
  MapFileSuffix,
} from '@open-northland/map-format';
import { loadMapDocuments, type MapLoad } from '../save/documents.js';
import { storedPreview } from '../save/preview.js';
import { editorRecord, savedFiles } from '../save/record.js';
import type { SaveStore } from '../save/serve.js';
import { type RestoreFailure, RestoreRefused, restoreVersion } from '../versions/restore.js';
import { mapFormatZip } from './format-zip.js';
import type { CopyFailure, ImportFailure, LibraryRequest, LibraryResponse } from './protocol.js';
import { ImportRefused, importConvertedMap, importMapZip, storedMapZip } from './zip.js';

export interface LibraryServerDeps {
  /** The platform's map store, on desktop over the port the page handed over. */
  readonly open: (desktop: MessagePort | null) => SaveStore;
  readonly now: () => number;
  /** The RAR decoder's binary, fetched only once a map comes in a RAR. */
  readonly unrarWasm: () => Promise<ArrayBuffer>;
}

/** What the worker's global scope and a test's stand-in share. */
export interface LibraryPort {
  postMessage(message: LibraryResponse, transfer?: Transferable[]): void;
  onmessage: ((event: { readonly data: LibraryRequest }) => void) | null;
}

interface Session {
  readonly save: SaveStore;
  readonly content: LoweringRows;
  readonly names: MapContentNames;
}

/** A copy the worker refused, with what the author is told. */
class CopyRefused extends Error {
  constructor(readonly failure: CopyFailure) {
    super(`The map was not copied (${failure.kind})`);
  }
}

/** The buffers under every typed array of `value`, each once, which a post moves instead of copying. */
function buffersOf(value: unknown, found: Set<ArrayBufferLike> = new Set()): Set<ArrayBufferLike> {
  if (ArrayBuffer.isView(value)) found.add(value.buffer);
  else if (value instanceof Map) for (const item of value.values()) buffersOf(item, found);
  else if (Array.isArray(value)) for (const item of value) buffersOf(item, found);
  else if (typeof value === 'object' && value !== null)
    for (const item of Object.values(value)) buffersOf(item, found);
  return found;
}

/**
 * Serves the library's work off the page's thread: it opens a library map, reading its documents and
 * files through the store and checking them as the editor opens a map, so the page takes the decoded
 * lanes by transfer; it copies one („Powiel”), storing it as a new editor map under the copy's
 * identity through the store's `installNew`; it writes one to a zip, and the stored files of a map whose
 * record the build does not read as they are; it reads a zip or RAR in, asking first about a map it
 * holds under the file's id; and it restores a version of a map as its working copy.
 * Requests run one after another; a refused copy or file leaves the library as it was.
 */
export function serveLibrary(port: LibraryPort, deps: LibraryServerDeps): void {
  let session: Session | null = null;
  let queue: Promise<void> = Promise.resolve();
  port.onmessage = ({ data }) => {
    if (data.kind === 'open') {
      session = { save: deps.open(data.desktop), content: data.content, names: data.names };
      return;
    }
    const opened = session;
    queue = queue.then(async () => {
      try {
        if (opened === null) throw new Error('a request came before the library opened');
        if (data.kind === 'load') {
          const load = await loadStored(opened, data.mapId);
          port.postMessage({ kind: 'loaded', id: data.id, load }, [...buffersOf(load)] as ArrayBuffer[]);
        } else if (data.kind === 'export') {
          const record = await listed(opened.save.store, data.mapId);
          const written =
            record === undefined ? null : await storedMapZip(opened.save.store, record, opened.names);
          if (written instanceof Uint8Array)
            port.postMessage({ kind: 'exported', id: data.id, zip: written }, [written.buffer]);
          else port.postMessage({ kind: 'notExported', id: data.id, missing: written });
        } else if (data.kind === 'exportKept') {
          const files = await opened.save.store.keptFiles(data.mapId);
          if (files === null || files.size === 0)
            port.postMessage({ kind: 'notExported', id: data.id, missing: null });
          else {
            const zip = mapFormatZip(data.mapId, files);
            port.postMessage({ kind: 'exported', id: data.id, zip }, [zip.buffer]);
          }
        } else if (data.kind === 'import') {
          const ended = await importMapZip(opened, data, deps.now(), deps.unrarWasm);
          port.postMessage(
            ended.kind === 'imported'
              ? { kind: 'imported', id: data.id, map: ended.map }
              : { kind: 'held', id: data.id, held: ended.held },
          );
        } else if (data.kind === 'importConverted') {
          const { map, notes } = await importConvertedMap(opened, data, deps.now());
          port.postMessage({ kind: 'converted', id: data.id, map, notes });
        } else if (data.kind === 'restoreVersion') {
          const before = await restoreVersion(opened, data, deps.now());
          port.postMessage({ kind: 'restored', id: data.id, before });
        } else port.postMessage({ kind: 'copied', id: data.id, mapId: await copy(opened, data, deps) });
      } catch (error) {
        if (data.kind === 'import' || data.kind === 'importConverted')
          port.postMessage({ kind: 'notImported', id: data.id, failure: importFailureOf(error) });
        else if (data.kind === 'restoreVersion')
          port.postMessage({ kind: 'notRestored', id: data.id, failure: restoreFailureOf(error) });
        else port.postMessage({ kind: 'refused', id: data.id, failure: failureOf(error) });
      }
    });
  };
}

type CopyOrder = Extract<LibraryRequest, { kind: 'copy' }>;

/** The stored editor map `mapId` the library lists, out of the bin; undefined for none. */
async function listed(store: SaveStore['store'], mapId: string) {
  return (await store.list()).find(
    (item) => item.mapId === mapId && item.source === 'editor' && !inBin(item),
  );
}

/** Library map `mapId` as the editor opens it, or none when the store holds it no more. */
async function loadStored(session: Session, mapId: string): Promise<MapLoad> {
  const { store } = session.save;
  const record = await listed(store, mapId);
  return record === undefined
    ? { map: null, missing: [] }
    : loadMapDocuments(mapId, session.names, store.fetchFor(record), holdsEditorDocument(record));
}

async function copy(session: Session, order: CopyOrder, deps: LibraryServerDeps): Promise<string> {
  const { store, fullOf } = session.save;
  const record = await listed(store, order.mapId);
  if (record === undefined) throw new CopyRefused({ kind: 'removed' });
  if (record.revision !== order.revision) throw new CopyRefused({ kind: 'changed' });
  const loaded = await loadMapDocuments(
    order.mapId,
    session.names,
    store.fetchFor(record),
    holdsEditorDocument(record),
  );
  if (loaded.map === null) throw new CopyRefused({ kind: 'unreadable' });
  const editor = loaded.editor?.kind === 'read' ? { editor: loaded.editor.document } : {};
  const model = openMapModel(copyAsEditorMap({ ...loaded.map, ...editor }, order.copy), loaded.assets);
  const preview = await previewOf(record, loaded.map.meta.assets, store.fetchFor(record));
  const save = await saveMap(model, [], null, {
    stamp: order.copy.made,
    assetFile: (id) => loaded.assets.get(id),
    content: session.content,
    ...(preview === null ? {} : { preview }),
  });
  if (save === null) throw new Error('a new map wrote no document');
  const files = savedFiles(save, loaded.keptEditor);
  const sizes = new Map<MapFileSuffix, number>(
    [...files].map(([suffix, bytes]) => [suffix, bytes.byteLength]),
  );
  const copied = editorRecord(model, save, sizes, order.storeRevision, deps.now(), {
    names: session.names,
    release: order.copy.made.release,
  });
  try {
    await store.installNew(copied.mapId, [{ record: copied, files }]);
  } catch (error) {
    throw error instanceof MapStorageFullError
      ? new CopyRefused({ kind: 'full', where: fullOf, needs: copied.size })
      : error;
  }
  return copied.mapId;
}

/** The stored terrain preview of `record`'s map, which a copy of the same terrain keeps; null without
 *  one or for a file no menu may show. */
async function previewOf(
  record: InstalledMapRecord,
  listed: readonly Asset[],
  fetchFile: ContentFetch,
): Promise<MapAssetFile | null> {
  const preview = storedPreview(record, listed);
  if (preview === null) return null;
  const response = await fetchFile(mapFilePath(record.mapId, preview.suffix));
  if (!response.ok) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  return shownMapPicture(preview.type, bytes) ? { type: preview.type, bytes } : null;
}

/** Why a request failed that no refusal of its own explains: another window wrote the map since the
 *  request read it, or the store failed. */
const storeFailure = (error: unknown) =>
  error instanceof InstalledMapChangedError
    ? ({ kind: 'changed' } as const)
    : ({ kind: 'failed', message: error instanceof Error ? error.message : String(error) } as const);

const failureOf = (error: unknown): CopyFailure =>
  error instanceof CopyRefused ? error.failure : storeFailure(error);

const restoreFailureOf = (error: unknown): RestoreFailure =>
  error instanceof RestoreRefused ? error.failure : storeFailure(error);

const importFailureOf = (error: unknown): ImportFailure =>
  error instanceof ImportRefused ? error.failure : storeFailure(error);
