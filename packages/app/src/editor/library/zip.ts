import type { AssetId } from '@open-northland/data';
import { assetUses } from '@open-northland/editor/assets';
import { type ConversionNotes, conversionNotes } from '@open-northland/editor/check';
import {
  copyAsEditorMap,
  copyLeavesOutSiege,
  type SaveStamp,
  saveMap,
  storedMapOf,
} from '@open-northland/editor/io';
import {
  type EditableMeta,
  type EditorDocument,
  editableMeta,
  type MapModel,
  openMapModel,
  readEditorDocument,
} from '@open-northland/editor/model';
import {
  assetOfSuffix,
  editorDocumentSuffix,
  isEditorMapId,
  type LoweringRows,
  MAP_DOCUMENT_SUFFIXES,
  type MapAssetFile,
  type MapContentNames,
  type MapDocuments,
  type MapFileSuffix,
  type MetaDocument,
  placedTextDocument,
  subMapDocumentOfSuffix,
  validateMap,
} from '@open-northland/map-format';
import { compareMapCopies } from '@open-northland/map-import/map-compare';
import type { VersionKind } from '@open-northland/map-import/map-versions';
import { MAX_MAP_ZIP_BYTES, mapZip, readMapZip } from '@open-northland/map-import/map-zip';
import { readMapFiles } from '../../content/map/documents.js';
import { mapAssetsProblem } from '../../content/map-source/asset-check.js';
import { assetFileSuffix } from '../../content/map-source/files.js';
import {
  checkedStage,
  holdsEditorDocument,
  InstalledMapChangedError,
  type InstalledMapRecord,
  inBin,
  MapStorageFullError,
} from '../../content/map-source/installed.js';
import type { InstalledMapStore } from '../../content/map-source/store.js';
import type { MissingFile } from '../map-file/refusal.js';
import { copyTitle } from '../save/copy-name.js';
import { loadMapDocuments } from '../save/documents.js';
import { editorRecord, savedFiles } from '../save/record.js';
import type { SaveStore } from '../save/serve.js';
import { makeVersion } from '../versions/make.js';
import type { VersionPut } from '../versions/store.js';
import type { HeldMap, ImportedMap, ImportFailure, LibraryRequest } from './protocol.js';

/** A map's file the library does not take, with what the author is told. */
export class ImportRefused extends Error {
  constructor(readonly failure: ImportFailure) {
    super(`The map's file was not read (${failure.kind})`);
  }
}

/**
 * The zip of `record`'s map, every file of the map format as the store serves it: neither the terrain
 * preview, which the editor bakes again at a save, nor a copy the store keeps of older documents. A
 * map of a newer release, or one this build does not read, is written as it is stored. For a map this
 * build reads that lists a picture or recording its store lacks, that file instead, named by where
 * the map uses it as its documents read against `names`: the import refuses a map without it.
 */
export async function storedMapZip(
  store: InstalledMapStore,
  record: InstalledMapRecord,
  names: MapContentNames,
): Promise<Uint8Array<ArrayBuffer> | MissingFile> {
  const files = await store.servedFiles(record);
  const meta = files.get(MAP_DOCUMENT_SUFFIXES.meta);
  if (meta === undefined) throw new Error('The stored map has no meta document');
  const lacking = readMeta(meta, record.mapId)?.assets.find((asset) => !files.has(assetFileSuffix(asset)));
  if (lacking === undefined) return mapFormatZip(record.mapId, files);
  const loaded = await loadMapDocuments(
    record.mapId,
    names,
    store.fetchFor(record),
    holdsEditorDocument(record),
  );
  const use =
    loaded.map === null ? undefined : assetUses(openMapModel(loaded.map, loaded.assets)).get(lacking.id)?.[0];
  return { type: lacking.type, use: use ?? null };
}

/** The meta document `bytes` hold as this build reads it, or null for any other bytes. */
function readMeta(bytes: Uint8Array, mapId: string): MetaDocument | null {
  try {
    const read = placedTextDocument('meta', JSON.parse(new TextDecoder().decode(bytes)), mapId);
    return read.ok ? read.document : null;
  } catch {
    return null;
  }
}

/** The asset ids a meta document's text lists, read without its schema, which a newer build's may
 *  not pass; null for a text that lists none as JSON. */
function listedAssetIds(meta: Uint8Array | undefined): ReadonlySet<string> | null {
  if (meta === undefined) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(meta));
  } catch {
    return null;
  }
  const assets = typeof raw === 'object' && raw !== null && 'assets' in raw ? raw.assets : null;
  if (!Array.isArray(assets)) return null;
  return new Set(
    assets.flatMap((asset: unknown) =>
      typeof asset === 'object' && asset !== null && 'id' in asset && typeof asset.id === 'string'
        ? [asset.id]
        : [],
    ),
  );
}

/** The files of a map the format holds: every one but an asset its meta document does not list, as
 *  the editor's terrain preview is; a meta document that cannot be read keeps every asset. */
function mapFormatFiles(
  files: ReadonlyMap<MapFileSuffix, Uint8Array>,
): ReadonlyMap<MapFileSuffix, Uint8Array> {
  const listed = listedAssetIds(files.get(MAP_DOCUMENT_SUFFIXES.meta));
  return new Map(
    [...files].filter(([suffix]) => {
      const asset = assetOfSuffix(suffix);
      return asset === null || listed === null || listed.has(asset.id);
    }),
  );
}

/** The zip an export writes of map `mapId` from `files` as its store serves them: every document and
 *  each asset the meta document lists, so not the editor's terrain preview (`mapFormatFiles`). */
export function mapFormatZip(
  mapId: string,
  files: ReadonlyMap<MapFileSuffix, Uint8Array>,
): Uint8Array<ArrayBuffer> {
  return mapZip(mapId, mapFormatFiles(files));
}

/** What an import reads a map with: the store it goes into, the content rows its listing row is
 *  lowered through, and the content names its check reads it against. */
export interface ImportInto {
  readonly save: SaveStore;
  readonly content: LoweringRows;
  readonly names: MapContentNames;
}

type ImportOrder = Extract<LibraryRequest, { kind: 'import' }>;

/** What a map read from a file takes in the library when it goes in as a copy: its new identity, the
 *  titles it keeps clear of and the store revision its record takes. */
type NewMapOrder = Pick<ImportOrder, 'copy' | 'taken' | 'storeRevision'>;

/** A map's files before any of them is trusted: the id they name, the documents as text by suffix
 *  and the asset files by asset id. */
interface UntrustedMap {
  readonly mapId: string;
  readonly texts: ReadonlyMap<MapFileSuffix, string>;
  readonly assets: ReadonlyMap<AssetId, MapAssetFile>;
}

/** A map's files once read as the game's loader reads them: its documents, the asset files its meta
 *  document lists, and the editor's document where the files hold one it reads, or its text where
 *  they hold one it leaves out, which the store keeps as it came. */
interface ReadMap {
  readonly mapId: string;
  readonly map: MapDocuments & { readonly meta: EditableMeta };
  readonly assets: ReadonlyMap<AssetId, MapAssetFile>;
  readonly editor: EditorDocument | null;
  readonly keptEditor?: string;
}

/** How a zip's import ended: the map stored, or a map the library holds under the file's id, about
 *  which the author is asked before anything is stored. */
export type ZipImport =
  | { readonly kind: 'imported'; readonly map: ImportedMap }
  | { readonly kind: 'held'; readonly held: HeldMap };

const BEFORE_IMPORT: VersionKind = { kind: 'auto', reason: 'beforeImport' };

/** Whether `suffix` names a script document, the main map's or a sub-map's. */
const isScript = (suffix: MapFileSuffix): boolean =>
  suffix === MAP_DOCUMENT_SUFFIXES.script || subMapDocumentOfSuffix(suffix)?.document === 'script';

/**
 * `texts` with each script document's siege left out, and whether one held one. A file from outside
 * is never this build's own conversion of an original, which alone holds a siege, whatever its meta
 * document says. A text that is no JSON object stays as it is, for the reader to refuse.
 */
function withoutSiege(texts: ReadonlyMap<MapFileSuffix, string>): {
  readonly texts: ReadonlyMap<MapFileSuffix, string>;
  readonly leftOut: boolean;
} {
  let leftOut = false;
  const kept = new Map(texts);
  for (const [suffix, text] of texts) {
    if (!isScript(suffix)) continue;
    let script: unknown;
    try {
      script = JSON.parse(text);
    } catch {
      continue;
    }
    const modules: unknown = isRecord(script) ? script.modules : undefined;
    if (!isRecord(script) || !isRecord(modules) || modules.siege === undefined) continue;
    const { siege: _, ...rest } = modules;
    kept.set(suffix, JSON.stringify({ ...script, modules: rest }));
    leftOut = true;
  }
  return { texts: kept, leftOut };
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const refuse = (failure: ImportFailure): never => {
  throw new ImportRefused(failure);
};

/**
 * Reads the map of a zip into the library, the file read only when its size fits a map's zip. An
 * author's map keeps the file's id and identity (`storeOwn`) while the library holds nothing under
 * that id; a held map is answered as a question instead (`heldMapOf`), which the author settles with
 * `copy` or `replace`. A converted original, a map whose id is no editor map's (`isEditorMapId`), so
 * could stand in another namespace's place, the unsaved map open in the editor, and a map whose held
 * copy no comparison reads go in as a copy under `order.copy`'s id (`storeNewMap`).
 */
export async function importMapZip(into: ImportInto, order: ImportOrder, now: number): Promise<ZipImport> {
  if (order.file.size > MAX_MAP_ZIP_BYTES) refuse({ kind: 'zip', refusal: 'tooLarge' });
  const zip = await readMapZip(new Uint8Array(await order.file.arrayBuffer()));
  if (!zip.ok) return refuse({ kind: 'zip', refusal: zip.refusal });
  const outside = withoutSiege(zip.texts);
  const read = readFiles(into, { ...zip, texts: outside.texts });
  const imported = (map: ImportedMap): ZipImport => ({
    kind: 'imported',
    map: { ...map, siegeLeftOut: outside.leftOut },
  });
  const copied = async (): Promise<ZipImport> =>
    imported((await storeNewMap(into, read, order, now)).imported);
  const { way } = order;
  if (way.kind === 'copy' || read.map.meta.origin.kind === 'original' || !isEditorMapId(read.mapId))
    return copied();
  if (way.kind === 'replace') return imported(await replaceHeld(into, read, way.over, order, now));
  let held = await heldMapOf(into, read);
  if (held === null && read.mapId === way.open) return copied();
  if (held === null) {
    try {
      return imported(await storeOwn(into, read, order, now));
    } catch (error) {
      // Another window took the id meanwhile: that map is the one held now.
      if (!(error instanceof InstalledMapChangedError)) throw error;
      held = await heldMapOf(into, read);
    }
  }
  return held === null || held === 'unread' ? copied() : { kind: 'held', held };
}

type ConvertedOrder = Extract<LibraryRequest, { kind: 'importConverted' }>;

/** Stores a map the game's local import converted from the original format as a new map
 *  (`storeNewMap`), with the notes of what its conversion lost and changed. */
export async function importConvertedMap(
  into: ImportInto,
  order: ConvertedOrder,
  now: number,
): Promise<{ readonly map: ImportedMap; readonly notes: ConversionNotes }> {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const texts = new Map<MapFileSuffix, string>();
  const assets = new Map<AssetId, MapAssetFile>();
  for (const [suffix, bytes] of order.converted.files) {
    const asset = assetOfSuffix(suffix);
    if (asset !== null) assets.set(asset.id, { type: asset.type, bytes });
    else {
      try {
        texts.set(suffix, decoder.decode(bytes));
      } catch {
        refuse({ kind: 'zip', refusal: 'damaged' });
      }
    }
  }
  const read = readFiles(into, { mapId: order.converted.mapId, texts, assets });
  const stored = await storeNewMap(into, read, order, now);
  return { map: stored.imported, notes: conversionNotes(order.converted.report, stored.read) };
}

/**
 * `files` read as the game's loader reads them, refused unless their documents read, name the map
 * their file names give, list only asset files that are among them and pass the install checks, and
 * carry a language the editor knows. A map the game would refuse past that reads as a draft.
 */
function readFiles(into: ImportInto, files: UntrustedMap): ReadMap {
  const read = validateMap({ copy: 'whole', ...storedMapOf(files.texts), assets: files.assets }, into.names);
  const { map } = read;
  if (map === null)
    return refuse(
      read.ok ? { kind: 'zip', refusal: 'damaged' } : { kind: 'unreadable', stage: checkedStage(read) },
    );
  if (map.meta.header.map !== files.mapId) refuse({ kind: 'zip', refusal: 'damaged' });
  const assets = new Map<AssetId, MapAssetFile>();
  for (const { id } of map.meta.assets) {
    const file = files.assets.get(id);
    if (file !== undefined) assets.set(id, file);
  }
  if (mapAssetsProblem(map.meta.assets, assets) !== null) refuse({ kind: 'assets' });
  const { meta } = map;
  if (!editableMeta(meta)) return refuse({ kind: 'language', language: meta.language });
  const editorText = files.texts.get(editorDocumentSuffix(null));
  const editor = editorText === undefined ? null : readEditorDocument(editorText);
  return {
    mapId: files.mapId,
    map: { ...map, meta },
    assets,
    editor: editor?.kind === 'read' ? editor.document : null,
    ...(editor?.kind === 'dropped' && editorText !== undefined ? { keptEditor: editorText } : {}),
  };
}

/** What `storeNewMap`, `storeOwn` and `replaceHeld` write of `model`, made of `read`: every document,
 *  the editor's kept where `read` leaves it out, and each listed asset, its save stamped `stamp`, the
 *  record at `storeRevision` checked as `release` saved it. */
function writtenMap(
  into: ImportInto,
  model: MapModel,
  read: ReadMap,
  stamp: SaveStamp,
  storeRevision: string,
  now: number,
): { readonly record: InstalledMapRecord; readonly files: Map<MapFileSuffix, Uint8Array> } {
  const save = saveMap(model, [], null, {
    stamp,
    assetFile: (id) => read.assets.get(id),
    content: into.content,
  });
  if (save === null) throw new Error('a new map wrote no document');
  const files = savedFiles(save, read.keptEditor);
  const sizes = new Map<MapFileSuffix, number>(
    [...files].map(([suffix, bytes]) => [suffix, bytes.byteLength]),
  );
  const record = editorRecord(model, save, sizes, storeRevision, now, {
    names: into.names,
    release: stamp.release,
  });
  return { record, files };
}

/** The map `record` stands for, as the library tells the author it took it. */
const importedOf = (
  record: InstalledMapRecord,
  model: MapModel,
  map: ReadMap,
  how: Pick<ImportedMap, 'renamed' | 'replaced'>,
): ImportedMap => ({
  mapId: record.mapId,
  title: model.meta.title,
  ...how,
  refused: record.editor?.check.refused[0] ?? null,
  players: record.index.players ?? [],
  siegeLeftOut: copyLeavesOutSiege(map.map),
});

/** The model of `read` as its file holds it: its own id and identity, its editor's document. */
const ownModel = (read: ReadMap): MapModel =>
  openMapModel({ ...read.map, ...(read.editor === null ? {} : { editor: read.editor }) }, read.assets);

/** The stamp of `read`'s last save, which a map that keeps its identity is written with. Only a
 *  converted original has none, and one goes in as a copy. */
function savedStampOf(read: ReadMap): SaveStamp {
  const { saved } = read.map.meta.identity;
  if (saved === undefined) throw new Error('an author’s map names its last save');
  return saved;
}

/** Stores `record` and `files` as a map the store holds nothing of, a full store refused. */
async function installed(
  into: ImportInto,
  record: InstalledMapRecord,
  files: Map<MapFileSuffix, Uint8Array>,
) {
  try {
    await into.save.store.installNew(record.mapId, [{ record, files }]);
  } catch (error) {
    if (error instanceof MapStorageFullError)
      refuse({ kind: 'full', where: into.save.fullOf, needs: record.size });
    throw error;
  }
}

/**
 * Stores `read` as a new map under `order.copy`'s id through `installNew`, so it never replaces one.
 * A title some map of `order.taken` carries in every language takes a copy name. Answers the map
 * stored and its documents as read.
 */
async function storeNewMap(
  into: ImportInto,
  read: ReadMap,
  order: NewMapOrder,
  now: number,
): Promise<{ readonly imported: ImportedMap; readonly read: MapDocuments }> {
  const title = copyTitle(read.map.meta.title, order.taken);
  const copied = { ...read.map, ...(read.editor === null ? {} : { editor: read.editor }) };
  const model = openMapModel(
    copyAsEditorMap(copied, title === null ? order.copy : { ...order.copy, title }),
    read.assets,
  );
  const { record, files } = writtenMap(into, model, read, order.copy.made, order.storeRevision, now);
  await installed(into, record, files);
  return {
    imported: importedOf(record, model, read, { renamed: title !== null, replaced: false }),
    read: read.map,
  };
}

/** Stores `read` under the id, identity and origin its file gives, while the store holds nothing of
 *  that id: `installNew` rejects with `InstalledMapChangedError` otherwise. */
async function storeOwn(
  into: ImportInto,
  read: ReadMap,
  order: NewMapOrder,
  now: number,
): Promise<ImportedMap> {
  const model = ownModel(read);
  const { record, files } = writtenMap(into, model, read, savedStampOf(read), order.storeRevision, now);
  await installed(into, record, files);
  return importedOf(record, model, read, { renamed: false, replaced: false });
}

/**
 * What the library holds under `read`'s id: null for nothing, `unread` for a record or documents this
 * build does not read, which no comparison can be made with; otherwise the held map with how `read`
 * stands to it. Only a map of the editor may be replaced: a download or a conversion never is.
 */
async function heldMapOf(into: ImportInto, read: ReadMap): Promise<HeldMap | 'unread' | null> {
  const { store } = into.save;
  const inventory = await store.inventory();
  if (inventory.unreadable.some((item) => item.mapId === read.mapId)) return 'unread';
  const record = inventory.maps.find((item) => item.mapId === read.mapId);
  if (record === undefined) return null;
  const { files } = await readMapFiles(record.mapId, store.fetchFor(record), holdsEditorDocument(record));
  const { map } = validateMap(files, into.names);
  if (map === null) return 'unread';
  return {
    mapId: record.mapId,
    title: map.meta.title,
    revision: record.revision,
    comparison: compareMapCopies(read.map, map),
    replaceable: record.source === 'editor',
    binned: inBin(record),
  };
}

/**
 * Puts `read` in place of the editor map held under its id, while the store holds it at revision
 * `over`, keeping the file's identity even at a lower revision: the author chose it. The held map is
 * first kept as an automatic version; a replace that cannot keep it writes nothing. The map leaves
 * the bin if it lay there; its versions stay with it.
 */
async function replaceHeld(
  into: ImportInto,
  read: ReadMap,
  over: string,
  order: NewMapOrder,
  now: number,
): Promise<ImportedMap> {
  const { store, versions, fullOf } = into.save;
  const record = (await store.list()).find((item) => item.mapId === read.mapId && item.source === 'editor');
  if (record === undefined || record.revision !== over) return refuse({ kind: 'changed' });
  let kept: VersionPut;
  try {
    kept = await makeVersion(versions, record.mapId, await store.servedFiles(record), BEFORE_IMPORT, now);
  } catch (error) {
    kept = { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
  if (kept.kind !== 'made') return refuse({ kind: 'notKept', put: kept });
  const model = ownModel(read);
  const { record: replaced, files } = writtenMap(
    into,
    model,
    read,
    savedStampOf(read),
    order.storeRevision,
    now,
  );
  // An asset's file is named by its bytes: one the store holds stays as it is.
  const written = new Map(
    [...files].filter(([suffix]) => assetOfSuffix(suffix) === null || !record.suffixes.includes(suffix)),
  );
  try {
    await store.update(replaced, written, record.revision);
  } catch (error) {
    if (error instanceof InstalledMapChangedError) return refuse({ kind: 'changed' });
    if (error instanceof MapStorageFullError)
      return refuse({ kind: 'full', where: fullOf, needs: replaced.size });
    throw error;
  }
  return importedOf(replaced, model, read, { renamed: false, replaced: true });
}
