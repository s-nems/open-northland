import { atlasImagePath, contentFetch } from '@open-northland/content/url';
import { type BobAtlasSet, decodeAtlasFrames } from '@open-northland/data';
import {
  type BmdProject,
  type BmdProjectFrame,
  projectFromAtlasFrames,
} from '@open-northland/formats/bmd/index';
import { decodeGreyAlphaPng } from '@open-northland/formats/png';
import { unzlibSync } from 'fflate';

/** A content pack graphic served as an indexed sheet plus palette. */
export interface ContentExample {
  readonly stem: string;
  /** The stem's 256-colour palette, base64. */
  readonly palette: string;
}

/** An example the converter cannot load from the served content. */
export class ContentExampleError extends Error {
  constructor(detail: string) {
    super(`content example: ${detail}`);
    this.name = 'ContentExampleError';
  }
}

/** The content pack stems with an indexed sheet and palette, sorted by stem. */
export function contentExamples(set: BobAtlasSet): ContentExample[] {
  const examples: ContentExample[] = [];
  for (const [stem, entry] of Object.entries(set.stems)) {
    if (entry.palette === undefined) continue;
    examples.push({ stem, palette: entry.palette });
  }
  return examples.sort((a, b) => a.stem.localeCompare(b.stem));
}

/**
 * Converts one content pack example into a PNG project: every visible frame becomes an 8-bit bob
 * carrying its palette indices, and empty frames stay empty entries in the metadata.
 */
export async function contentExampleToProject(
  set: BobAtlasSet,
  stem: string,
  palette: Uint8Array,
): Promise<BmdProject> {
  const entry = Object.hasOwn(set.stems, stem) ? set.stems[stem] : undefined;
  if (entry === undefined) throw new ContentExampleError(`unknown stem ${stem}`);
  if (entry.palette === undefined || entry.imageEncoding !== 'index-coverage-png') {
    throw new ContentExampleError(`${stem} has no indexed sheet`);
  }
  const geometry = set.geometries[entry.geometry];
  if (geometry === undefined) throw new ContentExampleError(`${stem} has no geometry`);
  let response: Response;
  try {
    response = await contentFetch(atlasImagePath(entry.image));
  } catch (err) {
    throw new ContentExampleError(err instanceof Error ? err.message : `${entry.image} fetch failed`);
  }
  if (!response.ok) throw new ContentExampleError(`${entry.image} answered HTTP ${response.status}`);
  let sheet: Awaited<ReturnType<typeof decodeGreyAlphaPng>>;
  try {
    sheet = await decodeGreyAlphaPng(new Uint8Array(await response.arrayBuffer()), {
      inflate: async (packed) => unzlibSync(packed),
    });
  } catch (err) {
    throw new ContentExampleError(err instanceof Error ? err.message : `${entry.image} unreadable`);
  }
  const frames: BmdProjectFrame[] = decodeAtlasFrames(geometry).map((frame) => {
    const { rect, offsetX, offsetY } = frame;
    const width = Math.max(0, rect.width);
    const height = Math.max(0, rect.height);
    if (width === 0 || height === 0) {
      return { offsetX, offsetY, width, height, indices: new Uint8Array(0), coverage: new Uint8Array(0) };
    }
    const indices = new Uint8Array(width * height);
    const coverage = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      const sourceY = rect.y + y;
      if (sourceY < 0 || sourceY >= sheet.height) continue;
      for (let x = 0; x < width; x++) {
        const sourceX = rect.x + x;
        if (sourceX < 0 || sourceX >= sheet.width) continue;
        const from = (sourceY * sheet.width + sourceX) * 2;
        const to = y * width + x;
        indices[to] = sheet.pixels[from] ?? 0;
        coverage[to] = sheet.pixels[from + 1] ?? 0;
      }
    }
    return { offsetX, offsetY, width, height, indices, coverage };
  });
  return projectFromAtlasFrames(stem, palette, geometry.firstBobId, frames);
}
