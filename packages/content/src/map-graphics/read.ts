import { ASSET_MAX_BYTES, type Asset } from '@open-northland/map-format';
import { assetFileSuffix, type MapFileSource, mapFilePath } from '../map-source/files.js';
import { readBodyCapped } from '../net.js';

/**
 * Reads a map's imported graphic files from the map's own store, by asset id, within the `.bmd` cap.
 * A missing file, an unlisted id or a map without files resolves null.
 */
export function readMapGraphicAssets(
  assets: readonly Asset[],
  files: MapFileSource | null,
): (asset: string) => Promise<Uint8Array | null> {
  const listed = new Map(
    assets.filter((asset) => asset.type === 'application/x-bmd').map((asset) => [asset.id, asset]),
  );
  return async (id) => {
    const asset = listed.get(id);
    if (asset === undefined || files === null || files.lacking?.has(id) === true) return null;
    try {
      const response = await files.fetch(mapFilePath(files.mapId, assetFileSuffix(asset)));
      if (!response.ok) return null;
      return await readBodyCapped(response, ASSET_MAX_BYTES[asset.type]);
    } catch {
      return null;
    }
  };
}
