import {
  InstalledMapChangedError,
  type InstalledMapRecord,
  inBin,
  MapStorageFullError,
  MigrationNotKeptError,
} from '@open-northland/content/map-source/installed';
import type { InstalledMapStore } from '@open-northland/content/map-source/store';
import type { AssetId } from '@open-northland/data';
import { assetUses } from '@open-northland/editor/assets';
import {
  copyAsEditorMap,
  growsPastCap,
  type MapSave,
  type SavedMap,
  type StoredMap,
  saveMap,
  storedTexts,
  type TerrainEncodings,
  terrainEncodings,
  type VersionName,
} from '@open-northland/editor/io';
import { changed, type DocumentRef, editedRefs, type MapContent } from '@open-northland/editor/model';
import type { RgbaImage } from '@open-northland/formats/image';
import {
  assetOfSuffix,
  assetSuffix,
  documentOfSuffix,
  EDITOR_DOCUMENT_SUFFIX,
  isMapFileSuffix,
  type LoweringRows,
  MAP_DOCUMENT_SUFFIXES,
  MAP_FORMAT_VERSION,
  type MapAssetFile,
  type MapContentNames,
  type MapFileSuffix,
  MetaDocument,
  mayHoldRenamedName,
  type ShapeCache,
  shapeCache,
  storedMapOf,
} from '@open-northland/map-format';
import type { VersionKind } from '@open-northland/map-import/map-versions';
import { mapZip } from '@open-northland/map-import/map-zip';
import { diag } from '@open-northland/platform/log';
import type { MissingFile } from '../map-file/refusal.js';
import { makeVersion } from '../versions/make.js';
import type { MapVersionStore, VersionPut } from '../versions/store.js';
import { documentsKey } from './documents-key.js';
import { storedPreview } from './preview.js';
import type { SaveFailure, SaveRequest, SaveResponse } from './protocol.js';
import { editorRecord, savedFiles } from './record.js';

/** The store a worker saves into, what a full one without a budget of its own ran out of, and the
 *  versions of the author's maps kept beside it. */
export interface SaveStore {
  readonly store: InstalledMapStore;
  readonly fullOf: 'browser' | 'disk';
  readonly versions: MapVersionStore;
}

const SESSION_VERSION: VersionKind = { kind: 'auto', reason: 'session' };
const NAMED_VERSION: VersionKind = { kind: 'manual' };

export interface SaveServerDeps {
  /** The platform's map store, on desktop over the port the page handed over. */
  readonly open: (desktop: MessagePort | null) => SaveStore;
  readonly now: () => number;
  /** The file a save stores of the terrain preview the page baked; null keeps the stored one. Without
   *  it a save stores none. */
  readonly encodePreview?: (image: RgbaImage) => Promise<MapAssetFile | null>;
}

/** What the worker's global scope and a test's stand-in share. */
export interface SavePort {
  postMessage(message: SaveResponse, transfer?: Transferable[]): void;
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
  /** The content's names, which the check of each save reads the documents against. */
  readonly names: MapContentNames;
  map: MapContent;
  /** The meta revision of the store's copy while it still has to be read, before the first write
   *  over it; null once read, and for a map the store holds nothing of. */
  unread: number | null;
  /** The store revisions of the page's own writes it never heard the answer of. */
  readonly own: ReadonlySet<string>;
  /** The store revision the page knows the stored map at, which the first read checks; null for none. */
  readonly storedAt: string | null;
  /** The key of the documents the page knows at `storedAt`; null for none. */
  readonly storedKey: string | null;
  stored: Stored | null;
  /** Whether the stored map as the editing session found it is kept as a version, or no longer due:
   *  a save of the session wrote over it. */
  versioned: boolean;
  /** Whether the last try at that version failed, which the next save that writes reports. */
  versionLost: boolean;
  /** The newest revision an export of this session gave documents the store does not hold; null once
   *  the store holds that revision or one past it. A new `open` starts without one. */
  handedOut: HandedOut | null;
  /** The copy's terrains as saves encoded them: `changed` gives a scope a new terrain object on every
   *  change of its terrain, so a script's save encodes none again. */
  readonly encodings: TerrainEncodings;
  /** The stored documents as the last save's check parsed them, which the next one reads again where
   *  their text is the same. */
  readonly shapes: ShapeCache;
}

/** A revision an export wrote into a file, and the key of the documents it held there. */
interface HandedOut {
  readonly revision: number;
  readonly key: string;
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
        names: data.names,
        map: data.map,
        unread: data.stored,
        own: new Set(data.own),
        storedAt: data.storedAt,
        storedKey: data.storedKey,
        stored: null,
        versioned: data.versioned,
        versionLost: false,
        handedOut: null,
        encodings: terrainEncodings(),
        shapes: shapeCache(),
      };
      return;
    }
    const opened = session;
    queue = queue.then(async () => {
      try {
        if (opened === null) throw new Error('a save was asked for before its map');
        if (data.kind === 'export') {
          const written = await exported(opened, data);
          if (written instanceof Uint8Array)
            port.postMessage({ kind: 'exported', id: data.id, zip: written }, [written.buffer]);
          else port.postMessage({ kind: 'notExported', id: data.id, missing: written });
        } else port.postMessage(await save(opened, data, deps));
      } catch (error) {
        port.postMessage({ kind: 'refused', id: data.id, failure: failureOf(error) });
      }
    });
  };
}

type SaveOrder = Extract<SaveRequest, { kind: 'save' }>;
type ExportOrder = Extract<SaveRequest, { kind: 'export' }>;

/**
 * The map as a save of it now would leave the store, as one zip, written nowhere: the stored map
 * itself while the editor holds nothing a save has not stored, the map as it is open otherwise, and
 * a map the store holds nothing of, or no longer as the editor opened it, as it is open alone. A map
 * that lists a picture or recording the editor holds no file of gives the first such file instead.
 */
async function exported(
  session: Session,
  order: ExportOrder,
): Promise<Uint8Array<ArrayBuffer> | MissingFile> {
  for (const change of order.changes) session.map = changed(session.map, change);
  const lacking = session.map.meta.assets.find((asset) => !order.assets.has(asset.id));
  if (lacking !== undefined)
    return { type: lacking.type, use: assetUses(session.map).get(lacking.id)?.[0] ?? null };
  if (session.unread !== null) {
    try {
      session.stored = await readStored(session, session.unread, false, session.storedAt, session.storedKey);
      session.unread = null;
    } catch {
      // The next save reads the store again and says why it may not write.
    }
  }
  const last = session.stored;
  const edited = editedRefs(order.changes);
  const save = await pastHandedOut(session.handedOut, (taken) =>
    saveMap(session.map, edited, last?.saved ?? null, {
      stamp: order.stamp,
      assetFile: (id) => order.assets.get(id),
      content: session.content,
      encodings: session.encodings,
      ...(taken === undefined ? {} : { taken }),
    }),
  );
  const stored = save?.saved.stored ?? last?.saved.stored;
  if (stored === undefined) throw new Error('a new map wrote no document');
  const revision = save === null ? null : metaRevision(save.saved);
  if (save !== null && revision !== null && revision !== (last === null ? null : metaRevision(last.saved)))
    session.handedOut = { revision, key: contentKey(save.saved.stored) };
  const encoder = new TextEncoder();
  const files = new Map<MapFileSuffix, Uint8Array>(
    [...storedTexts(stored)].map(([suffix, text]) => [suffix, encoder.encode(text)]),
  );
  for (const asset of session.map.meta.assets) {
    const suffix = assetSuffix(asset);
    const file = order.assets.get(asset.id);
    if (file === undefined || !isMapFileSuffix(suffix))
      throw new Error(`save: ${suffix} names no asset file`);
    files.set(suffix, file.bytes);
  }
  return mapZip(session.map.meta.header.map, files);
}

async function save(session: Session, order: SaveOrder, deps: SaveServerDeps): Promise<SaveResponse> {
  for (const change of order.changes) session.map = changed(session.map, change);
  const preview = order.preview === undefined ? null : await encodedPreview(order.preview, deps);
  if (order.copy !== undefined) {
    const copy = copyAsEditorMap(session.map, order.copy);
    const written = await write(session, copy, [], null, order, preview, deps);
    if (written === null) throw new Error('a new map wrote no document');
    return savedAs(order.id, true, written);
  }
  const restore = order.restore === true;
  if (session.unread !== null) {
    session.stored = await readStored(session, session.unread, restore, session.storedAt, session.storedKey);
    session.unread = null;
  } else if (session.stored === null && session.own.size > 0) {
    session.stored = await unansweredFirstSave(session);
  }
  const edited = editedRefs(order.changes);
  let written: Stored | null;
  try {
    written = await write(session, session.map, edited, session.stored, order, preview, deps);
  } catch (error) {
    const last = session.stored;
    const known = last === null ? null : metaRevision(last.saved);
    if (!(error instanceof InstalledMapChangedError) || last === null || known === null) throw error;
    // The record moved under the save: the map is gone, in the bin, written by somebody else, or
    // written again with the documents it had, as a move into the bin and back writes it. Only in
    // that last case the same save goes on over it.
    const again = await readStored(session, known, restore, null, null);
    if (textsKey(again.saved.stored) !== textsKey(last.saved.stored)) throw new InstalledMapChangedError();
    session.stored = again;
    written = await write(session, session.map, edited, session.stored, order, preview, deps);
  }
  if (written === null && session.stored !== null && inBin(session.stored.record))
    written = await outOfBin(session, session.stored, order.revision);
  if (written !== null) session.stored = written;
  const stored = written ?? session.stored;
  if (stored === null) throw new Error('a new map wrote no document');
  const lost = written !== null && session.versionLost;
  if (lost) session.versionLost = false;
  return {
    ...savedAs(order.id, written !== null, stored),
    ...(order.versionName === undefined
      ? {}
      : { named: await namedVersion(session.save, stored, order.versionName, deps.now()) }),
    ...(lost ? { sessionVersionLost: true as const } : {}),
  };
}

/** Keeps `record`'s map as the store serves it as a version of `kind`; never rejects. */
async function keptVersion(
  save: SaveStore,
  record: InstalledMapRecord,
  kind: VersionKind,
  madeAt: number,
): Promise<VersionPut> {
  try {
    return await makeVersion(save.versions, record.mapId, await save.store.servedFiles(record), kind, madeAt);
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
}

/** Keeps the map `stored` holds as the version named `name`. A named version of that label and
 *  description at the stored revision already holds it, as when the same name is given again with no
 *  change since: it answers, and no second copy is stored. Never rejects. */
async function namedVersion(
  save: SaveStore,
  stored: Stored,
  name: VersionName,
  madeAt: number,
): Promise<VersionPut> {
  const revision = metaRevision(stored.saved);
  try {
    const held = (await save.versions.list(stored.record.mapId)).find(
      (version) =>
        version.kind === 'manual' &&
        version.label === name.label &&
        version.description === (name.description ?? null) &&
        version.revision === revision,
    );
    if (held !== undefined) return { kind: 'made', version: held };
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
  return keptVersion(save, stored.record, NAMED_VERSION, madeAt);
}

/** Before the session's first write over the stored map `last`, keeps that map as the session found
 *  it as an automatic version. One that fails is warned of and the save goes on. */
async function keepSessionStart(session: Session, last: Stored, madeAt: number): Promise<void> {
  if (session.versioned) return;
  const made = await keptVersion(session.save, last.record, SESSION_VERSION, madeAt);
  session.versioned = made.kind === 'made';
  session.versionLost = made.kind !== 'made';
  if (made.kind !== 'made')
    diag.warn('content', 'the session version was not kept', { mapId: last.record.mapId, put: made.kind });
}

/** The file `image` is stored as, or null when it cannot be written: the save goes on without it. */
async function encodedPreview(image: RgbaImage, deps: SaveServerDeps): Promise<MapAssetFile | null> {
  try {
    return (await deps.encodePreview?.(image)) ?? null;
  } catch (error) {
    diag.warn('content', `the map's preview was not written: ${String(error)}`);
    return null;
  }
}

function savedAs(id: number, wrote: boolean, stored: Stored): SaveResponse {
  const assets = [...stored.saved.assets].flatMap((suffix) => assetOfSuffix(suffix)?.id ?? []);
  const identity = metaIdentity(stored.saved);
  if (identity === null) throw new Error('The stored map has no meta document');
  return {
    kind: 'saved',
    id,
    wrote,
    mapId: stored.record.mapId,
    revision: identity.revision,
    ...(identity.version === undefined ? {} : { version: identity.version }),
    assets,
    preview: stored.saved.preview !== undefined,
  };
}

/** The identity the stored meta document names; null without one. */
function metaIdentity({ stored }: SavedMap): MetaDocument['identity'] | null {
  const { meta } = stored.documents;
  return meta === undefined ? null : MetaDocument.parse(JSON.parse(meta)).identity;
}

/** The revision the stored meta document names; null without one. */
const metaRevision = (saved: SavedMap): number | null => metaIdentity(saved)?.revision ?? null;

/** The store's copy of the session's map. Refuses with `removed` when the store holds none and with
 *  `binned` for one in the bin unless the save `restore`s it, and throws `InstalledMapChangedError`
 *  for one that is not the page's own write and stands at another meta revision than `expected` (null
 *  takes none but the page's own), or at another store revision than `at` where that is given with
 *  documents other than those of `key`: somebody else wrote the map since, or changed its files by hand.
 *  A move into the bin and back, or a renamed folder, changes the store revision alone. */
async function readStored(
  session: Session,
  expected: number | null,
  restore: boolean,
  at: string | null,
  key: string | null,
): Promise<Stored> {
  const { store } = session.save;
  const mapId = session.map.meta.header.map;
  const record = (await store.list()).find((item) => item.mapId === mapId && item.source === 'editor');
  if (record === undefined) throw new SaveRefused({ kind: 'removed' });
  if (inBin(record) && !restore) throw new SaveRefused({ kind: 'binned' });
  const files = await store.servedFiles(record);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const texts = new Map<MapFileSuffix, string>();
  const sizes = new Map<MapFileSuffix, number>();
  for (const [suffix, bytes] of files) {
    sizes.set(suffix, bytes.byteLength);
    // The editor's document is the store's text too, which a save compares and an export writes.
    if (documentOfSuffix(suffix) !== null || suffix === EDITOR_DOCUMENT_SUFFIX)
      texts.set(suffix, decoder.decode(bytes));
  }
  // A map served lifted holds the documents its lift gives, not those its record lists; of any other
  // map every listed file must be there.
  const olderFormat = record.mapFormat < MAP_FORMAT_VERSION;
  const lacking = olderFormat ? undefined : record.suffixes.find((suffix) => !files.has(suffix));
  if (lacking !== undefined) throw new Error(`The stored map lacks its file ${lacking}`);
  // A map holding a renamed name opened with the name it has now, so a save rewrites it as a lift.
  const renamed = [...texts.values()].some((text) => mayHoldRenamedName(text, session.names.aliases));
  const lifted = olderFormat || renamed;
  const stored = { ...storedMapOf(texts), ...(lifted ? { lifted: true as const } : {}) };
  const { meta } = stored.documents;
  const preview = storedPreview(
    record,
    meta === undefined ? [] : MetaDocument.parse(JSON.parse(meta)).assets,
  );
  const assets = new Set(
    record.suffixes.filter((suffix) => assetOfSuffix(suffix) !== null && suffix !== preview?.suffix),
  );
  const saved: SavedMap = {
    stored,
    assets,
    fingerprint: record.fingerprint,
    ...(preview === null ? {} : { preview: preview.suffix }),
  };
  if (!session.own.has(record.revision)) {
    const storeMoved = at !== null && record.revision !== at;
    const same = !storeMoved || (key !== null && (await documentsKey(stored)) === key);
    if (metaRevision(saved) !== expected || !same) throw new InstalledMapChangedError();
  }
  return { record, saved, sizes };
}

/** The store's copy of a map whose first save a dead worker never answered, where the store took it;
 *  null where it holds none of the page's own writes, and the first save is still to be made. */
async function unansweredFirstSave(session: Session): Promise<Stored | null> {
  const mapId = session.map.meta.header.map;
  const record = (await session.save.store.list()).find((item) => item.mapId === mapId);
  if (record === undefined || !session.own.has(record.revision)) return null;
  return readStored(session, null, false, null, null);
}

/** Takes the map `stored` holds out of the bin at store revision `revision`, its files as they are:
 *  what a save that restores it writes when nothing of the map changed. */
async function outOfBin(session: Session, stored: Stored, revision: string): Promise<Stored> {
  const { record } = stored;
  if (record.editor === undefined) throw new Error('The map in the bin is no editor map');
  const { store, fullOf } = session.save;
  try {
    const updated = await store.update(
      { ...record, revision, editor: { ...record.editor, binnedAt: null } },
      new Map(),
      record.revision,
    );
    return { ...stored, record: updated };
  } catch (error) {
    throw new SaveRefused(storeFailure(error, fullOf, record.size));
  }
}

/** The bytes of the map's documents among the file sizes `sizes`, which the game's loader caps; the
 *  editor's own document and the assets count apart. */
function documentBytes(sizes: ReadonlyMap<MapFileSuffix, number>): number {
  let bytes = 0;
  for (const [suffix, size] of sizes) if (documentOfSuffix(suffix) !== null) bytes += size;
  return bytes;
}

/** Writes one save of `map` over `last` through the store, with `preview` in place of the stored
 *  terrain preview unless null; null when the store already holds it. Refuses a save that would take
 *  the map's documents past what the game loads, unless the stored map is past it already and does not
 *  grow. */
async function write(
  session: Session,
  map: MapContent,
  edited: readonly DocumentRef[],
  last: Stored | null,
  order: SaveOrder,
  preview: MapAssetFile | null,
  deps: SaveServerDeps,
): Promise<Stored | null> {
  // A copy is another map: no file of the open map's revisions binds it.
  const handedOut = order.copy === undefined ? session.handedOut : null;
  const save = await pastHandedOut(handedOut, (taken) =>
    saveMap(map, edited, last?.saved ?? null, {
      stamp: order.stamp,
      assetFile: (id: AssetId) => order.assets.get(id),
      content: session.content,
      encodings: session.encodings,
      ...(preview === null ? {} : { preview }),
      ...(order.versionName === undefined ? {} : { named: order.versionName }),
      ...(taken === undefined ? {} : { taken }),
    }),
  );
  if (save === null) {
    // Nothing to write is saved only while the store still holds what this view of it says.
    const held = (await session.save.store.list()).find((item) => item.mapId === map.meta.header.map);
    if (last !== null && held?.revision !== last.record.revision) throw new InstalledMapChangedError();
    return null;
  }
  const files = savedFiles(save);
  const sizes = new Map<MapFileSuffix, number>();
  for (const suffix of save.suffixes) {
    const size = files.get(suffix)?.byteLength ?? last?.sizes.get(suffix);
    if (size === undefined) throw new Error(`The store holds no size of ${suffix}`);
    sizes.set(suffix, size);
  }
  const bytes = documentBytes(sizes);
  if (growsPastCap(last === null ? 0 : documentBytes(last.sizes), bytes))
    throw new SaveRefused({ kind: 'tooLarge', bytes });
  const mapId = map.meta.header.map;
  const record = editorRecord(map, save, sizes, order.revision, deps.now(), {
    names: session.names,
    release: order.stamp.release,
    shapes: session.shapes,
  });
  const { store } = session.save;
  try {
    // A map the store holds nothing of yet goes in only while no other write took its id.
    if (last === null) {
      await store.installNew(mapId, [{ record, files }]);
      // A map new to the store had nothing to keep; a copy leaves the open map's session as it was.
      if (order.copy === undefined) {
        session.versioned = true;
        storedPast(session, save);
      }
      return { record, saved: save.saved, sizes };
    }
    // A write of the terrain preview alone leaves the map's documents, and so its version, as they are.
    const documents = save.documents.size > 0;
    if (documents) await keepSessionStart(session, last, deps.now());
    const updated = await store.update(record, files, last.record.revision);
    if (documents) session.versioned = true;
    storedPast(session, save);
    return { record: updated, saved: save.saved, sizes };
  } catch (error) {
    // The save reads the store again for a write against a revision the map has left.
    if (error instanceof InstalledMapChangedError) throw error;
    throw new SaveRefused(storeFailure(error, session.save.fullOf, record.size));
  }
}

/** The key of every document `stored` holds, the editor's included, as they are. */
const textsKey = (stored: StoredMap): string =>
  JSON.stringify([...storedTexts(stored)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/**
 * The key of the documents `stored` holds as two copies of one revision compare them: every
 * document's text but the editor's, which changes no revision, the meta document without
 * `identity.saved`, which an export and the save after it stamp apart.
 */
function contentKey(stored: StoredMap): string {
  const texts = storedTexts(stored);
  texts.delete(EDITOR_DOCUMENT_SUFFIX);
  const meta = texts.get(MAP_DOCUMENT_SUFFIXES.meta);
  if (meta !== undefined) {
    const { identity, ...rest } = MetaDocument.parse(JSON.parse(meta));
    const { saved: _saved, ...kept } = identity;
    texts.set(MAP_DOCUMENT_SUFFIXES.meta, JSON.stringify({ ...rest, identity: kept }));
  }
  return JSON.stringify([...texts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/**
 * The save `plan` makes, made again past the revision an export handed out when it would give that
 * revision, or an earlier one, other documents than the file holds; documents equal to the file's
 * take its revision. So within one editing session two contents never share a revision, whatever a
 * file carried away; past a reload an export is forgotten, and the comparison of the file with the
 * stored map reports them `diverged` at an equal revision.
 */
async function pastHandedOut(
  handed: HandedOut | null,
  plan: (taken?: number) => Promise<MapSave | null>,
): Promise<MapSave | null> {
  const save = await plan();
  if (save === null || handed === null) return save;
  const revision = metaRevision(save.saved);
  const floor = contentKey(save.saved.stored) === handed.key ? handed.revision - 1 : handed.revision;
  return revision === null || revision > floor ? save : plan(floor);
}

/** Forgets the revision an export handed out once `save`, written, holds it or one past it. */
function storedPast(session: Session, save: MapSave): void {
  const revision = metaRevision(save.saved);
  if (session.handedOut !== null && revision !== null && revision >= session.handedOut.revision)
    session.handedOut = null;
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
  if (error instanceof MigrationNotKeptError) return { kind: 'migrationNotKept' };
  return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
}
