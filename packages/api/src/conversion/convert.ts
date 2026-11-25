import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CATALOG_MAP_ID, type CatalogConvertedMap } from '@open-northland/data';
import { type MapConversionView, textLanguages } from '@open-northland/data/map-format';
import { loadOggOpusEncoder, type OggOpusEncoder } from '@open-northland/formats/audio/opus';
import { convertMapTree, mapFiles, openArchive, renamedMap, terrainTables } from '@open-northland/map-import';
import { CATALOGUE_IMPORT_LIMITS } from './limits.js';
import { type CatalogMapOverlays, catalogOverlaySource } from './overlays.js';

const UNRAR_WASM_PATH = 'node-unrar-js/esm/js/unrar.wasm';
/** The libopus WebAssembly build every encoder of the game runs, Node and browser alike. */
const OPUS_WASM_PATH = '@evan/opus/wasm/simd.wasm';
/** The first repeat of a map id inside one entry gets this suffix, the next one more. */
const FIRST_REPEAT = 2;

/** The unrar wasm binary that `openArchive` needs for a RAR, read once at start. */
export function loadUnrarWasm(): ArrayBuffer {
  const bytes = readFileSync(createRequire(import.meta.url).resolve(UNRAR_WASM_PATH));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

let opus: Promise<OggOpusEncoder> | undefined;

/** The Ogg Opus encoder a map's recordings convert with, instantiated on the first call. */
export function catalogueOpus(): Promise<OggOpusEncoder> {
  opus ??= loadOggOpusEncoder(readFileSync(createRequire(import.meta.url).resolve(OPUS_WASM_PATH)));
  return opus;
}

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

/** Opens a catalogue file and converts every map in it, each renamed into the entry's id space. Throws
 *  `MapImportError` for an archive or tree that yields no map. */
export async function convertArchive(
  bytes: Uint8Array,
  entryId: string,
  options: ConvertArchiveOptions,
): Promise<ArchiveConversion> {
  const onWarning = options.onWarning ?? (() => undefined);
  const tree = await openArchive(bytes, {
    unrarWasm: options.unrarWasm,
    name: entryId,
    limits: CATALOGUE_IMPORT_LIMITS,
  });
  const { maps: converted, skipped } = await convertMapTree(tree, {
    provenance: 'catalog',
    terrainTables: terrainTables(options.view),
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
      languages: textLanguages(renamed.documents.strings),
      cells: { width: renamed.terrainDocument.width, height: renamed.terrainDocument.height },
      index: renamed.index,
    });
    for (const [name, file] of own) files.set(name, utf8(file));
  }
  return { maps, files, datDigests: [...new Set(converted.map((map) => map.datDigest))] };
}
