import type { AssetId } from '@open-northland/data';
import {
  assetOfSuffix,
  editorDocumentSuffix,
  keptCopyFormat,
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
} from '@open-northland/data/map-format';
import { assetUses } from '@open-northland/editor/assets';
import { type ConversionNotes, conversionNotes } from '@open-northland/editor/check';
import { copyAsEditorMap, copyLeavesOutSiege, saveMap, storedMapOf } from '@open-northland/editor/io';
import { editableMeta, openMapModel, readEditorDocument } from '@open-northland/editor/model';
import { MAX_MAP_ZIP_BYTES, mapZip, readMapZip } from '@open-northland/map-import/map-zip';
import { mapAssetsProblem } from '../../content/map-source/asset-check.js';
import { assetFileSuffix } from '../../content/map-source/files.js';
import {
  checkedStage,
  holdsEditorDocument,
  type InstalledMapRecord,
  MapStorageFullError,
} from '../../content/map-source/installed.js';
import type { InstalledMapStore } from '../../content/map-source/store.js';
import type { MissingFile } from '../map-file/refusal.js';
import { copyTitle } from '../save/copy-name.js';
import { loadMapDocuments } from '../save/documents.js';
import { editorRecord, savedFiles } from '../save/record.js';
import type { SaveStore } from '../save/serve.js';
import type { ImportedMap, ImportFailure, LibraryRequest } from './protocol.js';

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
  if (lacking === undefined) return mapZip(record.mapId, mapFormatFiles(files));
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

/** The files of a map the format holds: every one but a copy its store keeps of older documents and
 *  an asset its meta document does not list, as the editor's terrain preview is; a meta document
 *  that cannot be read keeps every asset. */
export function mapFormatFiles(
  files: ReadonlyMap<MapFileSuffix, Uint8Array>,
): ReadonlyMap<MapFileSuffix, Uint8Array> {
  const listed = listedAssetIds(files.get(MAP_DOCUMENT_SUFFIXES.meta));
  return new Map(
    [...files].filter(([suffix]) => {
      const asset = assetOfSuffix(suffix);
      return keptCopyFormat(suffix) === null && (asset === null || listed === null || listed.has(asset.id));
    }),
  );
}

/** What an import reads a map with: the store it goes into, the content rows its listing row is
 *  lowered through, and the content names its check reads it against. */
export interface ImportInto {
  readonly save: SaveStore;
  readonly content: LoweringRows;
  readonly names: MapContentNames;
}

type ImportOrder = Extract<LibraryRequest, { kind: 'import' }>;

/** What a map read from a file takes in the library: its new identity, the titles it keeps clear of
 *  and the store revision its record takes. */
type NewMapOrder = Pick<ImportOrder, 'copy' | 'taken' | 'storeRevision'>;

/** A map's files before any of them is trusted: the id they name, the documents as text by suffix
 *  and the asset files by asset id. */
interface UntrustedMap {
  readonly mapId: string;
  readonly texts: ReadonlyMap<MapFileSuffix, string>;
  readonly assets: ReadonlyMap<AssetId, MapAssetFile>;
}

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
 * Reads the map of a zip into the library as a new map under `order.copy`'s id (`storeNewMap`). The
 * file is read only when its size fits a map's zip.
 */
export async function importMapZip(into: ImportInto, order: ImportOrder, now: number): Promise<ImportedMap> {
  if (order.file.size > MAX_MAP_ZIP_BYTES) refuse({ kind: 'zip', refusal: 'tooLarge' });
  const zip = await readMapZip(new Uint8Array(await order.file.arrayBuffer()));
  if (!zip.ok) return refuse({ kind: 'zip', refusal: zip.refusal });
  const outside = withoutSiege(zip.texts);
  const stored = await storeNewMap(into, { ...zip, texts: outside.texts }, order, now);
  return { ...stored.imported, siegeLeftOut: outside.leftOut };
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
  const stored = await storeNewMap(into, { mapId: order.converted.mapId, texts, assets }, order, now);
  return { map: stored.imported, notes: conversionNotes(order.converted.report, stored.read) };
}

/**
 * Stores `files` in the library as a new map under `order.copy`'s id, through the store's
 * `installNew`, so it never replaces a map: a second read of one file makes a second map. The map goes
 * in only when its documents read as a map's, as the game's loader reads them, and every picture and
 * recording it lists is among its files and passes the checks an installed map's files pass. A map
 * the game would refuse past that goes in as a draft, its check stored as a save stores it. It keeps
 * its title unless a map of `order.taken` carries it in every language; then it takes a copy name. It
 * names the map it copies and that map's revision, whether or not a store holds it, and keeps the
 * editor's document the files hold where this build reads it. Answers the map stored and its
 * documents as they were read.
 */
async function storeNewMap(
  into: ImportInto,
  files: UntrustedMap,
  order: NewMapOrder,
  now: number,
): Promise<{ readonly imported: ImportedMap; readonly read: MapDocuments }> {
  const read = validateMap({ copy: 'whole', ...storedMapOf(files.texts), assets: files.assets }, into.names);
  const { map } = read;
  if (map === null)
    return refuse(
      read.ok ? { kind: 'zip', refusal: 'damaged' } : { kind: 'unreadable', stage: checkedStage(read) },
    );
  if (map.meta.header.map !== files.mapId) refuse({ kind: 'zip', refusal: 'damaged' });
  const held = new Map<AssetId, MapAssetFile>();
  for (const { id } of map.meta.assets) {
    const file = files.assets.get(id);
    if (file !== undefined) held.set(id, file);
  }
  if (mapAssetsProblem(map.meta.assets, held) !== null) refuse({ kind: 'assets' });
  const { store, fullOf } = into.save;
  const title = copyTitle(map.meta.title, order.taken);
  const { meta } = map;
  if (!editableMeta(meta)) return refuse({ kind: 'language', language: meta.language });
  const editorText = files.texts.get(editorDocumentSuffix(null));
  const editor = editorText === undefined ? null : readEditorDocument(editorText, files.mapId);
  const copied = { ...map, meta, ...(editor?.kind === 'read' ? { editor: editor.document } : {}) };
  const model = openMapModel(
    copyAsEditorMap(copied, title === null ? order.copy : { ...order.copy, title }),
    held,
  );
  const save = saveMap(model, [], null, {
    stamp: order.copy.made,
    assetFile: (id) => held.get(id),
    content: into.content,
  });
  if (save === null) throw new Error('a new map wrote no document');
  const written = savedFiles(save);
  const sizes = new Map<MapFileSuffix, number>(
    [...written].map(([suffix, bytes]) => [suffix, bytes.byteLength]),
  );
  const record = editorRecord(model, save, sizes, order.storeRevision, now, {
    names: into.names,
    release: order.copy.made.release,
  });
  try {
    await store.installNew(record.mapId, [{ record, files: written }]);
  } catch (error) {
    if (error instanceof MapStorageFullError) refuse({ kind: 'full', where: fullOf, needs: record.size });
    throw error;
  }
  return {
    imported: {
      mapId: record.mapId,
      title: model.meta.title,
      renamed: title !== null,
      refused: record.editor?.check.refused[0] ?? null,
      players: record.index.players ?? [],
      siegeLeftOut: copyLeavesOutSiege(map),
    },
    read: map,
  };
}
