import { IR_VERSION } from '@open-northland/data/ir-version';
import {
  type AssetId,
  assetOfSuffix,
  type LoweringRows,
  MAP_FORMAT_VERSION,
  type MapFileSuffix,
  MetaDocument,
} from '@open-northland/data/map-format';
import { copyAsEditorMap, type SavedMap, saveMap, storedMapOf } from '@open-northland/editor/io';
import type { DocumentRef, MapContent } from '@open-northland/editor/model';
import { mapFilePath } from '../../../content/map-source/files.js';
import {
  INSTALLED_MAP_RECORD_VERSION,
  InstalledMapChangedError,
  type InstalledMapRecord,
  inBin,
  MapStorageFullError,
} from '../../../content/map-source/installed.js';
import type { InstalledMapStore } from '../../../content/map-source/store.js';
import { changed } from './changes.js';
import type { SaveFailure, SaveRequest, SaveResponse } from './protocol.js';

/** The store a worker saves into, and what a full one without a budget of its own ran out of. */
export interface SaveStore {
  readonly store: InstalledMapStore;
  readonly fullOf: 'browser' | 'disk';
}

export interface SaveServerDeps {
  /** The platform's map store, on desktop over the port the page handed over. */
  readonly open: (desktop: MessagePort | null) => SaveStore;
  readonly now: () => number;
}

/** What the worker's global scope and a test's stand-in share. */
export interface SavePort {
  postMessage(message: SaveResponse): void;
  onmessage: ((event: { readonly data: SaveRequest }) => void) | null;
}

/** The map the store holds, as the worker last wrote or read it. */
interface Stored {
  readonly record: InstalledMapRecord;
  readonly saved: SavedMap;
  /** The bytes of every stored file. */
  readonly sizes: ReadonlyMap<MapFileSuffix, number>;
}

interface Session {
  readonly save: SaveStore;
  readonly content: LoweringRows;
  map: MapContent;
  /** The meta revision of the store's copy while it still has to be read, before the first write
   *  over it; null once read, and for a map the store holds nothing of. */
  unread: number | null;
  /** The store revisions of the page's own writes it never heard the answer of. */
  readonly own: ReadonlySet<string>;
  stored: Stored | null;
}

/**
 * Serves the saves of one open map off the page's thread. It keeps a copy of the map's lanes and
 * documents, which each save brings up to date with what changed, and the store's own texts, so a
 * save writes the documents that differ and nothing else. Requests run one after another. A refused
 * write leaves the worker's view of the store as it was, so the next save tries the same write again.
 */
export function serveSaves(port: SavePort, deps: SaveServerDeps): void {
  let session: Session | null = null;
  let queue: Promise<void> = Promise.resolve();
  port.onmessage = ({ data }) => {
    if (data.kind === 'open') {
      session = {
        save: deps.open(data.desktop),
        content: data.content,
        map: data.map,
        unread: data.stored,
        own: new Set(data.own),
        stored: null,
      };
      return;
    }
    const opened = session;
    queue = queue.then(async () => {
      try {
        if (opened === null) throw new Error('a save was asked for before its map');
        port.postMessage(await save(opened, data, deps));
      } catch (error) {
        port.postMessage({ kind: 'refused', id: data.id, failure: failureOf(error) });
      }
    });
  };
}

type SaveOrder = Extract<SaveRequest, { kind: 'save' }>;

async function save(session: Session, order: SaveOrder, deps: SaveServerDeps): Promise<SaveResponse> {
  for (const change of order.changes) session.map = changed(session.map, change);
  if (order.copy !== undefined) {
    const copy = copyAsEditorMap(session.map, order.copy);
    const written = await write(session, copy, [], null, order, deps);
    if (written === null) throw new Error('a new map wrote no document');
    return savedAs(order.id, true, written);
  }
  if (session.unread !== null) {
    session.stored = await readStored(session, session.unread);
    session.unread = null;
  }
  const edited = order.changes.map(({ subMap, document }) => ({ subMap, document }) as DocumentRef);
  const written = await write(session, session.map, edited, session.stored, order, deps);
  if (written !== null) session.stored = written;
  const stored = written ?? session.stored;
  if (stored === null) throw new Error('a new map wrote no document');
  return savedAs(order.id, written !== null, stored);
}

function savedAs(id: number, wrote: boolean, stored: Stored): SaveResponse {
  const assets = [...stored.saved.assets].flatMap((suffix) => assetOfSuffix(suffix)?.id ?? []);
  const revision = metaRevision(stored.saved);
  if (revision === null) throw new Error('The stored map has no meta document');
  return { kind: 'saved', id, wrote, mapId: stored.record.mapId, revision, assets };
}

/** The revision the stored meta document names; null without one. */
function metaRevision({ stored }: SavedMap): number | null {
  const { meta } = stored.documents;
  return meta === undefined ? null : MetaDocument.parse(JSON.parse(meta)).identity.revision;
}

/** The store's record of editor map `mapId`, or undefined; a map in the bin is removed for a save. */
async function storedRecord(
  store: InstalledMapStore,
  mapId: string,
): Promise<InstalledMapRecord | undefined> {
  return (await store.list()).find(
    (item) => item.mapId === mapId && item.source === 'editor' && !inBin(item),
  );
}

/** The store's copy of the session's map. Refuses with `removed` when the store holds none, and
 *  throws `InstalledMapChangedError` for one at another meta revision than `expected`, the one the
 *  page knows, that is not the page's own write: somebody else wrote the map since. */
async function readStored(session: Session, expected: number): Promise<Stored> {
  const { store } = session.save;
  const mapId = session.map.meta.identity.id;
  const record = await storedRecord(store, mapId);
  if (record === undefined) throw new SaveRefused({ kind: 'removed' });
  const fetchFile = store.fetchFor(record);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const texts = new Map<MapFileSuffix, string>();
  const sizes = new Map<MapFileSuffix, number>();
  const assets = new Set<MapFileSuffix>();
  for (const suffix of record.suffixes) {
    const response = await fetchFile(mapFilePath(mapId, suffix));
    if (!response.ok) throw new Error(`The stored map lacks its file ${suffix}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    sizes.set(suffix, bytes.byteLength);
    if (assetOfSuffix(suffix) === null) texts.set(suffix, decoder.decode(bytes));
    else assets.add(suffix);
  }
  const saved: SavedMap = { stored: storedMapOf(texts), assets, fingerprint: record.fingerprint };
  if (!session.own.has(record.revision) && metaRevision(saved) !== expected)
    throw new InstalledMapChangedError();
  return { record, saved, sizes };
}

/** Writes one save of `map` over `last` through the store; null when the store already holds it. */
async function write(
  session: Session,
  map: MapContent,
  edited: readonly DocumentRef[],
  last: Stored | null,
  order: SaveOrder,
  deps: SaveServerDeps,
): Promise<Stored | null> {
  const save = saveMap(map, edited, last?.saved ?? null, {
    stamp: order.stamp,
    assetFile: (id: AssetId) => order.assets.get(id),
    content: session.content,
  });
  if (save === null) return null;
  const encoder = new TextEncoder();
  const files = new Map<MapFileSuffix, Uint8Array>(save.assets);
  for (const [suffix, text] of save.documents) files.set(suffix, encoder.encode(text));
  const sizes = new Map<MapFileSuffix, number>();
  for (const suffix of save.suffixes) {
    const size = files.get(suffix)?.byteLength ?? last?.sizes.get(suffix);
    if (size === undefined) throw new Error(`The store holds no size of ${suffix}`);
    sizes.set(suffix, size);
  }
  const mapId = map.meta.identity.id;
  const record: InstalledMapRecord = {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'editor',
    revision: order.revision,
    mapId,
    entryId: mapId,
    fingerprint: save.saved.fingerprint,
    irVersion: IR_VERSION,
    mapFormat: MAP_FORMAT_VERSION,
    languages: save.languages,
    index: save.index,
    // An editor map's library row dates its last save.
    installedAt: deps.now(),
    size: [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0),
    suffixes: save.suffixes,
    editor: {
      width: map.main.terrain.width,
      height: map.main.terrain.height,
      copyOf: map.meta.origin.copyOf ?? null,
      binnedAt: null,
    },
  };
  const { store } = session.save;
  try {
    if (last === null) await store.install(mapId, [{ record, files }]);
    else await store.update(record, files, last.record.revision);
  } catch (error) {
    if (error instanceof InstalledMapChangedError && (await storedRecord(store, mapId)) === undefined)
      throw new SaveRefused({ kind: 'removed' });
    throw new SaveRefused(storeFailure(error, session.save.fullOf, record.size));
  }
  return { record, saved: save.saved, sizes };
}

/** A write the store refused, with what the author is told. */
class SaveRefused extends Error {
  constructor(readonly failure: SaveFailure) {
    super(`The map was not saved (${failure.kind})`);
  }
}

/** Why the store refused a write of a map that takes `needs` bytes. */
function storeFailure(error: unknown, fullOf: SaveStore['fullOf'], needs: number): SaveFailure {
  return error instanceof MapStorageFullError ? { kind: 'full', where: fullOf, needs } : failureOf(error);
}

function failureOf(error: unknown): SaveFailure {
  if (error instanceof SaveRefused) return error.failure;
  if (error instanceof InstalledMapChangedError) return { kind: 'changed' };
  return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
}
