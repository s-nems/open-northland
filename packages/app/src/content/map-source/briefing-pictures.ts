import { type BriefingDocument, convertedPictureAsset } from '@open-northland/data/map-format';
import { hypertextPictureUrl } from '../gui/gfx.js';
import { contentUrl } from '../url.js';
import { assetFileSuffix, mapFilePath } from './files.js';
import { findMapSource } from './sources.js';

/** The asset a converted page's picture file names. */
const pictureAsset = (file: string) => ({ id: convertedPictureAsset(file), type: 'image/png' }) as const;

/**
 * Where the mission book shows `mapId`'s page pictures from: an installed map's own store through
 * blob URLs, which live as long as the world's presentation, and every other map's served assets.
 */
export async function mapBriefingPictures(mapId: string | null, briefing: BriefingDocument | null) {
  const urls = new Map<string, string>();
  const dispose = (): void => {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  };
  // A world without a map shows no page of its own.
  const served = (file: string): string =>
    mapId === null
      ? hypertextPictureUrl(file)
      : contentUrl(mapFilePath(mapId, assetFileSuffix(pictureAsset(file))));
  const result = { url: (file: string) => urls.get(file) ?? served(file), dispose };
  if (mapId === null || briefing === null) return result;
  const source = await findMapSource(mapId);
  if (source === null || (source.local === undefined && source.catalog === undefined) || source.stale)
    return result;
  try {
    for (const file of pictureFiles(briefing)) {
      const response = await source.fetch(mapFilePath(mapId, assetFileSuffix(pictureAsset(file))));
      if (response.ok) urls.set(file, URL.createObjectURL(await response.blob()));
    }
  } catch {
    dispose();
  }
  return result;
}

/** The picture files any language of a converted page shows, each once. */
function pictureFiles(briefing: BriefingDocument): Set<string> {
  const files = new Set<string>();
  for (const page of briefing.pages) {
    if (!('converted' in page)) continue;
    for (const blocks of Object.values(page.converted)) {
      for (const block of blocks) if (block.kind === 'picture') files.add(block.file);
    }
  }
  return files;
}
