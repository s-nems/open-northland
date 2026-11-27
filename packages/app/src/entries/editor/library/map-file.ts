import {
  type AssetId,
  type LoweringRows,
  type MapAssetFile,
  type MapContentNames,
  type MapFileSuffix,
  validateMap,
} from '@open-northland/data/map-format';
import { copyAsEditorMap, saveMap, storedMapOf } from '@open-northland/editor/io';
import { openMapModel } from '@open-northland/editor/model';
import { MAX_MAP_ZIP_BYTES, mapZip, readMapZip } from '@open-northland/map-import/map-zip';
import { mapAssetsProblem } from '../../../content/map-source/asset-check.js';
import { mapFilePath } from '../../../content/map-source/files.js';
import {
  checkedStage,
  type InstalledMapRecord,
  MapStorageFullError,
} from '../../../content/map-source/installed.js';
import type { InstalledMapStore } from '../../../content/map-source/store.js';
import { copyTitle } from '../save/copy-name.js';
import { editorRecord, savedFiles } from '../save/record.js';
import type { SaveStore } from '../save/serve.js';
import type { ImportedMap, ImportFailure, LibraryRequest } from './protocol.js';

/** The id an editor or a generator map is made under, a lowercase UUID v4 (FORMAT.md "Identifiers"):
 *  a map of the file keeps it only in this form, which never names a map the game ships. */
const EDITOR_MAP_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A map's file the library does not take, with what the author is told. */
export class ImportRefused extends Error {
  constructor(readonly failure: ImportFailure) {
    super(`The map's file was not read (${failure.kind})`);
  }
}

/** The zip of `record`'s map, every file its record lists as the store serves it. */
export async function storedMapZip(
  store: InstalledMapStore,
  record: InstalledMapRecord,
): Promise<Uint8Array<ArrayBuffer>> {
  const fetchFile = store.fetchFor(record);
  const files = new Map<MapFileSuffix, Uint8Array>();
  for (const suffix of record.suffixes) {
    const response = await fetchFile(mapFilePath(record.mapId, suffix));
    if (!response.ok) throw new Error(`The stored map lacks its file ${suffix}`);
    files.set(suffix, new Uint8Array(await response.arrayBuffer()));
  }
  return mapZip(record.mapId, files);
}

/** What an import reads a map with: the store it goes into, the content rows its listing row is
 *  lowered through, and the content names its check reads it against. */
export interface ImportInto {
  readonly save: SaveStore;
  readonly content: LoweringRows;
  readonly names: MapContentNames;
}

type ImportOrder = Extract<LibraryRequest, { kind: 'import' }>;

/**
 * Reads the map of a zip into the library as a new map, through the store's `install`. The file is
 * read only when its size fits a map's zip, and the map goes in only when its documents read as a
 * map's, as the game's loader reads them, and every picture and recording it lists is in the file and
 * passes the checks an installed map's files pass. A map the game would refuse past that goes in as a
 * draft, its check stored as a save stores it. It keeps its own id unless the library holds a map of
 * that id, in the bin or not, or it is no editor map; then it goes in as a copy under `order.copy`,
 * named as a copy is.
 */
export async function importMapZip(into: ImportInto, order: ImportOrder, now: number): Promise<ImportedMap> {
  const refuse = (failure: ImportFailure): never => {
    throw new ImportRefused(failure);
  };
  if (order.file.size > MAX_MAP_ZIP_BYTES) refuse({ kind: 'zip', refusal: 'tooLarge' });
  const zip = await readMapZip(new Uint8Array(await order.file.arrayBuffer()));
  if (!zip.ok) return refuse({ kind: 'zip', refusal: zip.refusal });
  const read = validateMap({ copy: 'whole', ...storedMapOf(zip.texts), assets: zip.assets }, into.names);
  const { map } = read;
  if (map === null)
    return refuse(
      read.ok ? { kind: 'zip', refusal: 'damaged' } : { kind: 'unreadable', stage: checkedStage(read) },
    );
  if (map.meta.identity.id !== zip.mapId) refuse({ kind: 'zip', refusal: 'damaged' });
  const held = new Map<AssetId, MapAssetFile>();
  for (const { id } of map.meta.assets) {
    const file = zip.assets.get(id);
    if (file !== undefined) held.set(id, file);
  }
  if (mapAssetsProblem(map.meta.assets, held) !== null) refuse({ kind: 'assets' });
  const { store, fullOf } = into.save;
  const inventory = await store.inventory();
  const stored = [...inventory.maps, ...inventory.unreadable].some((item) => item.mapId === zip.mapId);
  // The save that wrote the file, which a map keeping its id keeps, so its meta reads as the file
  // wrote it; a converted original was never saved, so it never keeps its id.
  const kept = !stored && EDITOR_MAP_ID.test(zip.mapId) ? map.meta.identity.saved : undefined;
  const keeps = kept !== undefined;
  const title = keeps ? null : copyTitle(map.meta.title, order.taken);
  const model = openMapModel(
    keeps ? map : copyAsEditorMap(map, title === null ? order.copy : { ...order.copy, title }),
    held,
  );
  const save = saveMap(model, [], null, {
    stamp: kept ?? order.copy.made,
    assetFile: (id) => held.get(id),
    content: into.content,
  });
  if (save === null) throw new Error('a new map wrote no document');
  const files = savedFiles(save);
  const sizes = new Map<MapFileSuffix, number>(
    [...files].map(([suffix, bytes]) => [suffix, bytes.byteLength]),
  );
  const record = editorRecord(model, save, sizes, order.storeRevision, now, {
    names: into.names,
    release: order.copy.made.release,
  });
  try {
    await store.install(record.mapId, [{ record, files }]);
  } catch (error) {
    if (error instanceof MapStorageFullError) refuse({ kind: 'full', where: fullOf, needs: record.size });
    throw error;
  }
  return {
    mapId: record.mapId,
    title: model.meta.title,
    copied: !keeps,
    refused: record.editor?.check.refused[0] ?? null,
  };
}
