import {
  type Asset,
  type BriefingDocument,
  bookPictureAsset,
  bookPictureFile,
  isPictureAsset,
} from '@open-northland/map-format';
import { hypertextPictureUrl } from '../gui/gfx.js';
import { contentUrl } from '../url.js';
import { assetFileSuffix, type MapFileSource, mapFilePath } from './files.js';

/** The map's stored file a page's picture file names. */
const pictureSuffix = (file: string) => assetFileSuffix(bookPictureAsset(file));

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

/** The picture files the pages show in any language, each once: the file the book names each listed
 *  picture asset by, a film's being its poster's. */
function pictureFiles(briefing: BriefingDocument, assets: readonly Asset[]): Set<string> {
  const files = new Set<string>();
  const pictures = new Map(assets.filter(isPictureAsset).map((asset) => [asset.id, asset]));
  const posters = new Map(
    assets.flatMap((asset) => (asset.type === 'video/webm' ? [[asset.id, asset.poster] as const] : [])),
  );
  const add = (block: { readonly kind: string; readonly asset?: string | undefined }): void => {
    if (block.asset === undefined) return;
    const shown =
      block.kind === 'picture' ? block.asset : block.kind === 'film' ? posters.get(block.asset) : undefined;
    const asset = shown === undefined ? undefined : pictures.get(shown);
    if (asset !== undefined) files.add(bookPictureFile(asset));
  };
  for (const page of briefing.pages) {
    if ('layout' in page) page.layout.forEach(add);
    else for (const blocks of Object.values(page.converted)) blocks?.forEach(add);
  }
  return files;
}
