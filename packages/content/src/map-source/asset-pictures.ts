import { type Asset, isPictureAsset } from '@open-northland/map-format';
import { contentUrl } from '../url.js';
import { assetFileSuffix, type MapFileSource, mapFilePath } from './files.js';

/** A map's picture assets as something to draw, by asset id. */
export interface MapAssetPictures {
  /** Where picture `asset` shows from; null for an asset the map lacks, a copy without files, and a
   *  stored map's picture until its file was read. */
  url(asset: string): string | null;
  dispose(): void;
}

/**
 * Where the game shows a map's own pictures from outside the mission book: a served map's from its
 * URL, any other map's from its files through blob URLs made at the first ask, which live as long as
 * the world's presentation.
 */
export function mapAssetPictures(assets: readonly Asset[], files: MapFileSource | null): MapAssetPictures {
  const pictures = new Map(assets.filter(isPictureAsset).map((asset) => [asset.id, asset]));
  /** By asset id; null while its file is being read or could not be. */
  const urls = new Map<string, string | null>();
  let disposed = false;
  const read = async (id: string, path: string, source: MapFileSource): Promise<void> => {
    try {
      const response = await source.fetch(path);
      if (!response.ok) return;
      const blob = await response.blob();
      if (!disposed) urls.set(id, URL.createObjectURL(blob));
    } catch {
      // The picture stays missing: a question shows its words without it.
    }
  };
  return {
    url(id) {
      const asset = pictures.get(id);
      if (asset === undefined || files === null) return null;
      const path = mapFilePath(files.mapId, assetFileSuffix(asset));
      if (files.served) return contentUrl(path);
      if (!urls.has(id)) {
        urls.set(id, null);
        void read(id, path, files);
      }
      return urls.get(id) ?? null;
    },
    dispose() {
      disposed = true;
      for (const url of urls.values()) if (url !== null) URL.revokeObjectURL(url);
      urls.clear();
    },
  };
}
