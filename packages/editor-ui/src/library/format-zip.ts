import { assetOfSuffix, MAP_DOCUMENT_SUFFIXES, type MapFileSuffix } from '@open-northland/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';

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
