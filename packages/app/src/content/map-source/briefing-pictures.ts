import {
  type Asset,
  type BriefingDocument,
  convertedPictureAsset,
  convertedPictureFile,
  isPictureAsset,
} from '@open-northland/data/map-format';
import { hypertextPictureUrl } from '../gui/gfx.js';
import { contentUrl } from '../url.js';
import { assetFileSuffix, type MapFileSource, mapFilePath } from './files.js';

/** The map's stored file a page's picture file names. */
const pictureSuffix = (file: string) => assetFileSuffix(convertedPictureAsset(file));

/**
 * Where the mission book shows a map's pictures from. A page's picture is one of the map's assets:
 * a served map's from its URL, any other map's from its own files through blob URLs, which live as
 * long as the world's presentation. A copy without files, such as one a room sent a joining player
 * without them, shows no page picture. Every other picture, the history book's, is served under
 * `/gui/hypertext/`.
 */
export async function mapBriefingPictures(
  briefing: BriefingDocument | null,
  assets: readonly Asset[],
  files: MapFileSource | null,
) {
  const urls = new Map<string, string>();
  const dispose = (): void => {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  };
  const pages = briefing === null ? new Set<string>() : pictureFiles(briefing, assets);
  const page = (file: string): string | null => {
    if (files?.served === true) return contentUrl(mapFilePath(files.mapId, pictureSuffix(file)));
    return urls.get(file) ?? null;
  };
  const result = {
    url: (file: string): string | null => (pages.has(file) ? page(file) : hypertextPictureUrl(file)),
    dispose,
  };
  if (files === null || files.served) return result;
  try {
    for (const file of pages) {
      const response = await files.fetch(mapFilePath(files.mapId, pictureSuffix(file)));
      if (response.ok) urls.set(file, URL.createObjectURL(await response.blob()));
    }
  } catch {
    dispose();
  }
  return result;
}

/** The picture files the pages show in any language, each once; an editor page's picture goes by the
 *  file its rendering names its listed asset by. */
function pictureFiles(briefing: BriefingDocument, assets: readonly Asset[]): Set<string> {
  const files = new Set<string>();
  const pictures = new Map(assets.filter(isPictureAsset).map((asset) => [asset.id, asset]));
  for (const page of briefing.pages) {
    if ('layout' in page) {
      for (const block of page.layout) {
        const asset = block.kind === 'picture' ? pictures.get(block.asset) : undefined;
        if (asset !== undefined) files.add(convertedPictureFile(asset));
      }
      continue;
    }
    for (const blocks of Object.values(page.converted)) {
      for (const block of blocks) if (block.kind === 'picture') files.add(block.file);
    }
  }
  return files;
}
