import {
  type Asset,
  type AssetId,
  assetRefusals,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  type MapAssetFile,
  type MapContentNames,
  type MapDocuments,
  type MapFileSuffix,
  type MapFiles,
  placedTextDocument,
  SUB_MAP_DOCUMENTS,
  type SubMapId,
  subMapDocumentSuffix,
  validateMap,
} from '@open-northland/data/map-format';
import { assetFileSuffix, mapFilePath } from '../../../content/map-source/files.js';
import { readBodyCapped } from '../../../content/net.js';
import type { ContentFetch } from '../../../content/url.js';
import { diag } from '../../../diag/index.js';

/** A map's documents as its store serves them with the files of the assets it lists by id, or null
 *  with the files of its documents the store lacks, by name; none when the map is not there at all or
 *  its documents are there but are not a map's. */
export type MapLoad =
  | { readonly map: MapDocuments; readonly assets: ReadonlyMap<AssetId, MapAssetFile> }
  | { readonly map: null; readonly missing: readonly string[] };

/**
 * Map `mapId` as its store serves it, an installed map's from its own store: the documents of the
 * map and of every sub-map it lists that pass the format's shape stage, so a map the game refuses to
 * play still opens, and the files of the assets its meta document lists. The format's reader bounds
 * every size the documents name, so a hostile file is refused and never allocated by.
 */
export async function loadMapDocuments(
  mapId: string,
  content: MapContentNames,
  fetchFile: ContentFetch,
): Promise<MapLoad> {
  const absent: string[] = [];
  const text = async (suffix: MapFileSuffix): Promise<string | undefined> => {
    const response = await fetchFile(mapFilePath(mapId, suffix));
    if (response.ok) return response.text();
    absent.push(`${mapId}${suffix}`);
    return undefined;
  };
  const documents = Object.fromEntries(
    await Promise.all(
      MAP_DOCUMENTS.map(async (kind) => [kind, await text(MAP_DOCUMENT_SUFFIXES[kind])] as const),
    ),
  );
  // The model holds every sub-map the meta lists, which the validator requires of a whole copy.
  const subMaps = new Map(
    await Promise.all(
      listedSubMaps(mapId, documents.meta).map(
        async (subMap) =>
          [
            subMap,
            Object.fromEntries(
              await Promise.all(
                SUB_MAP_DOCUMENTS.map(
                  async (kind) => [kind, await text(subMapDocumentSuffix(subMap, kind))] as const,
                ),
              ),
            ),
          ] as const,
      ),
    ),
  );
  const files: MapFiles = { copy: 'whole', documents, subMaps, assets: null };
  const read = validateMap(files, content);
  if (read.map === null) {
    // Without its meta document the map is not there; its other files are not worth naming then.
    const missing = documents.meta === undefined ? [] : absent.sort();
    diag.warn('content', `map ${mapId} does not open`, { stage: read.ok ? null : read.stage, missing });
    return { map: null, missing };
  }
  const assets = await Promise.all(
    read.map.meta.assets.map(async (asset) => {
      const file = await storedAsset(mapId, asset, fetchFile);
      return file === null ? null : ([asset.id, file] as const);
    }),
  );
  return { map: read.map, assets: new Map(assets.filter((entry) => entry !== null)) };
}

/**
 * The stored file of `asset`, read by its id and never by a path the documents spell, or null when the
 * store lacks it, cannot read it, or holds other bytes than the meta document lists: the map opens and
 * the file shows as missing. Its declared length caps what is read.
 */
async function storedAsset(
  mapId: string,
  asset: Asset,
  fetchFile: (path: string) => Promise<Response>,
): Promise<MapAssetFile | null> {
  const missing = (why: string): null => {
    diag.warn('content', `map ${mapId} opens without its file ${asset.id} (${why})`);
    return null;
  };
  try {
    const response = await fetchFile(mapFilePath(mapId, assetFileSuffix(asset)));
    if (!response.ok) return missing(`HTTP ${response.status}`);
    const bytes = await readBodyCapped(response, asset.bytes);
    if (bytes === null) return missing(`more than ${asset.bytes} bytes`);
    const file: MapAssetFile = { type: asset.type, bytes };
    const [refused] = assetRefusals([asset], new Map([[asset.id, file]])).listed;
    return refused === undefined ? file : missing(refused.reason);
  } catch (error) {
    return missing(String(error));
  }
}

/** The sub-maps the meta document `text` of map `mapId` lists; none for one that does not read as
 *  that map's meta, which the validator then refuses. */
function listedSubMaps(mapId: string, text: string | undefined): readonly SubMapId[] {
  if (text === undefined) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const read = placedTextDocument('meta', raw, mapId);
  return read.ok ? read.document.subMaps.map((subMap) => subMap.id) : [];
}
