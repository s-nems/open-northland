import type { AssetId } from '@open-northland/data';
import { assetIdOf, type MapAssetFile } from '@open-northland/data/map-format';

/**
 * The bytes of a map's pictures and recordings by asset id: those the map opened with and every one
 * added since. Bytes stay for the session whether or not the meta document lists them, so an undone
 * upload's redo finds them again; what the map holds is what `meta.assets` lists.
 */
export interface AssetFiles {
  get(id: AssetId): MapAssetFile | undefined;
  /** Keeps `file` under the id its bytes give, one id for equal bytes, and answers that id. */
  put(file: MapAssetFile): AssetId;
}

/** The files `opened` holds, trusted as they are: a map's files are checked when it is installed. */
export function createAssetFiles(opened: ReadonlyMap<AssetId, MapAssetFile>): AssetFiles {
  const files = new Map(opened);
  return {
    get: (id) => files.get(id),
    put(file) {
      const id = assetIdOf(file.bytes);
      if (!files.has(id)) files.set(id, file);
      return id;
    },
  };
}
