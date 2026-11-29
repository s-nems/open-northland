import {
  type Asset,
  assetOfSuffix,
  assetSuffix,
  isPictureType,
  type MapAssetFile,
  type MapFileSuffix,
  type PictureType,
} from '@open-northland/data/map-format';
import type { RgbaImage } from '@open-northland/formats/image';
import type { InstalledMapRecord } from '../../../content/map-source/installed.js';
import { shownMapPicture } from '../../../content/map-source/picture.js';
import { canvasFile, PHOTOGRAPH_WEBP_QUALITY } from '../uploads/picture.js';

const WEBP = 'image/webp';
const RGBA = 4;

/**
 * The terrain preview `image` as a file the game's lists show: lossy WebP, or PNG from a browser that
 * cannot write WebP, as Safari's canvas does; null where no canvas writes it, or the file it writes is
 * none `shownMapPicture` takes.
 */
export async function encodeMapPreview(image: RgbaImage): Promise<MapAssetFile | null> {
  if (typeof OffscreenCanvas === 'undefined' || image.rgba.length !== image.width * image.height * RGBA)
    return null;
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.putImageData(new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height), 0, 0);
  const { type, bytes } = await canvasFile(canvas, WEBP, PHOTOGRAPH_WEBP_QUALITY);
  return isPictureType(type) && shownMapPicture(type, bytes) ? { type, bytes } : null;
}

/** The stored terrain preview of an editor map: the picture file its row names that its meta
 *  document does not list; null without one. */
export function storedPreview(
  record: Pick<InstalledMapRecord, 'index' | 'suffixes'>,
  listed: readonly Asset[],
): { readonly suffix: MapFileSuffix; readonly type: PictureType } | null {
  const own = new Set(listed.map(assetSuffix));
  for (const suffix of record.suffixes) {
    const asset = assetOfSuffix(suffix);
    if (asset === null || asset.id !== record.index.picture || own.has(suffix)) continue;
    if (isPictureType(asset.type)) return { suffix, type: asset.type };
  }
  return null;
}
