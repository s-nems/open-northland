import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { CATALOG_MAP_ID, type CatalogConvertedMap, type MapsIndexEntry } from '@open-northland/data';
import { lazyOggOpusEncoder, OGG_OPUS_WASM, type OggOpusEncoder } from '@open-northland/formats/audio/opus';
import {
  assetRefusals,
  encodeTerrain,
  type MapConversionView,
  mapRulesFingerprint,
  readMapDocuments,
  storedMapOf,
  textLanguages,
} from '@open-northland/map-format';
import {
  type ConversionTables,
  conversionTables,
  convertMapTree,
  MapImportError,
  mapFiles,
  openArchive,
  reheadedSubMap,
  renamedMap,
} from '@open-northland/map-import';
import { ownMapsIndexRow } from '@open-northland/map-import/index-entry';
import { type MapZipRead, readMapZip } from '@open-northland/map-import/map-zip';
import { CATALOGUE_IMPORT_LIMITS } from './limits.js';
import { type CatalogMapOverlays, catalogOverlaySource } from './overlays.js';

const UNRAR_WASM_PATH = 'node-unrar-js/esm/js/unrar.wasm';
/** The first repeat of a map id inside one entry gets this suffix, the next one more. */
const FIRST_REPEAT = 2;

/** The unrar wasm binary that `openArchive` needs for a RAR, read once at start. */
export function loadUnrarWasm(): ArrayBuffer {
  const bytes = readFileSync(createRequire(import.meta.url).resolve(UNRAR_WASM_PATH));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/** The Ogg Opus encoder a map's recordings convert with. */
export const catalogueOpus = lazyOggOpusEncoder(() =>
  readFile(createRequire(import.meta.url).resolve(OGG_OPUS_WASM)),
);

export interface ArchiveConversion {
  readonly maps: readonly CatalogConvertedMap[];
  /** Every sidecar by file name, the map id first: `<mapId><suffix>`. */
  readonly files: ReadonlyMap<string, Uint8Array>;
  /** The raw `map.dat` SHA-256 of every converted map, the name its translation overlays are filed under. */
  readonly datDigests: readonly string[];
}

export interface ConvertArchiveOptions {
  readonly unrarWasm: ArrayBuffer;
  readonly opus: () => Promise<OggOpusEncoder>;
  readonly mapOverlays: CatalogMapOverlays;
  /** The content rows the maps are lifted with (`readConversionView`). */
  readonly view: MapConversionView;
  readonly onWarning?: (message: string) => void;
}

/** `<entryId>-<slug>`, with `-2`, `-3` for a slug already taken inside the entry. */
function uniqueMapId(entryId: string, slug: string, taken: Set<string>): string {
  const base = `${entryId}-${slug}`;
  let mapId = base;
  for (let repeat = FIRST_REPEAT; taken.has(mapId); repeat++) mapId = `${base}-${repeat}`;
  if (!CATALOG_MAP_ID.test(mapId)) throw new Error(`map id ${mapId} is not a valid map id`);
  taken.add(mapId);
  return mapId;
}

function utf8(file: string | Uint8Array): Uint8Array {
  return typeof file === 'string' ? Buffer.from(file, 'utf8') : file;
}

type ReadMapZip = Extract<MapZipRead, { ok: true }>;

/** A map the editor saved, as the catalogue serves it: its documents are the map itself, so they are
 *  renamed into the entry's id space and served as they are. */
async function convertEditorArchive(
  zip: ReadMapZip,
  entryId: string,
  tables: ConversionTables,
): Promise<ArchiveConversion> {
  const parsed = readMapDocuments({ copy: 'whole', ...storedMapOf(zip.texts), assets: zip.assets });
  if ('stage' in parsed)
    throw new MapImportError('decode-failed', `map zip: its documents are refused at ${parsed.stage}`);
  if (parsed.meta.header.map !== zip.mapId)
    throw new MapImportError('decode-failed', 'map zip: its documents name another map');
  if (!assetRefusals(parsed.meta.assets, zip.assets).empty)
    throw new MapImportError('decode-failed', 'map zip: its assets do not match their listing');

  const mapId = uniqueMapId(entryId, zip.mapId, new Set());
  const main = reheadedSubMap(
    {
      terrainDocument: encodeTerrain(parsed.main.terrain),
      scriptDocument: parsed.main.script,
      texts: parsed.main.texts,
      briefing: parsed.main.briefing,
    },
    { map: mapId },
  );
  const subMaps = new Map(
    [...parsed.subMaps].map(([id, scope]) => [
      id,
      reheadedSubMap(
        {
          terrainDocument: encodeTerrain(scope.terrain),
          scriptDocument: scope.script,
          texts: scope.texts,
          briefing: scope.briefing,
        },
        { map: mapId },
      ),
    ]),
  );
  const documents = {
    meta: { ...parsed.meta, header: { ...parsed.meta.header, map: mapId } },
    texts: main.texts,
    briefing: main.briefing,
  };
  const fingerprint = mapRulesFingerprint(
    {
      ...parsed.main,
      items: parsed.meta.items,
      peoples: parsed.meta.peoples,
      balance: parsed.meta.balance,
    },
    [...parsed.subMaps].map(([id, scope]) => ({ id, ...scope })),
  );
  // The row lists it as a catalogue map under the name its author's zip gave it, like a converted one.
  const index: MapsIndexEntry = {
    ...ownMapsIndexRow({ script: main.scriptDocument, documents, content: tables.lowering }, fingerprint),
    provenance: { kind: 'catalog', folder: zip.mapId },
  };
  const files = new Map<string, Uint8Array>();
  for (const [name, file] of mapFiles({
    id: mapId,
    terrainDocument: main.terrainDocument,
    scriptDocument: main.scriptDocument,
    documents,
    subMaps,
    assets: zip.assets,
  })) {
    files.set(name, utf8(file));
  }
  return {
    maps: [
      {
        mapId,
        folder: zip.mapId,
        fingerprint,
        languages: textLanguages(documents.texts),
        cells: { width: parsed.main.terrain.width, height: parsed.main.terrain.height },
        index,
      },
    ],
    files,
    datDigests: [],
  };
}

/** Opens a catalogue file and converts every map in it, each renamed into the entry's id space. Throws
 *  `MapImportError` for an archive or tree that yields no map. */
export async function convertArchive(
  bytes: Uint8Array,
  entryId: string,
  options: ConvertArchiveOptions,
): Promise<ArchiveConversion> {
  const onWarning = options.onWarning ?? (() => undefined);
  const tables = conversionTables(options.view);
  const editor = await readMapZip(bytes);
  if (editor.ok) return convertEditorArchive(editor, entryId, tables);
  const tree = await openArchive(bytes, {
    unrarWasm: options.unrarWasm,
    name: entryId,
    limits: CATALOGUE_IMPORT_LIMITS,
  });
  const { maps: converted, skipped } = await convertMapTree(tree, {
    provenance: 'catalog',
    tables,
    opus: options.opus,
    overlays: catalogOverlaySource(options.mapOverlays),
    onWarning,
  });
  for (const { folder, message } of skipped) onWarning(`${folder} skipped: ${message}`);
  const taken = new Set<string>();
  const maps: CatalogConvertedMap[] = [];
  const files = new Map<string, Uint8Array>();
  for (const map of converted) {
    const mapId = uniqueMapId(entryId, map.id, taken);
    const renamed = renamedMap(map, mapId);
    const own = mapFiles(renamed);
    maps.push({
      mapId,
      folder: map.id,
      fingerprint: renamed.index.fingerprint,
      languages: textLanguages(renamed.documents.texts),
      cells: { width: renamed.terrainDocument.width, height: renamed.terrainDocument.height },
      index: renamed.index,
    });
    for (const [name, file] of own) files.set(name, utf8(file));
  }
  return { maps, files, datDigests: [...new Set(converted.map((map) => map.datDigest))] };
}
