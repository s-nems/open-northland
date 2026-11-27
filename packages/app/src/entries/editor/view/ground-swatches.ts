import type { GroundRules } from '@open-northland/editor/terrain';
import { patternSrcRect, type TerrainTextureSet } from '@open-northland/render';
import { loadPatternColours } from '../../../content/map/minimap-ground.js';
import { contentUrl } from '../../../content/url.js';

/** How a ground shows in a palette: a piece of its own texture, over its mean colour. */
export interface GroundSwatch {
  /** `0xRRGGBB`; none for a page that was not read. */
  readonly colour: number | undefined;
  /** The texture page and where the ground's pattern starts on it, in page px. */
  readonly page: string;
  readonly x: number;
  readonly y: number;
}

/**
 * The swatch of each material a tool paints, as the ground's pages give it: the pattern the material
 * takes at the map's first cell. A material whose pattern the texture set lacks has none.
 */
export async function loadGroundSwatches(
  rules: Pick<GroundRules, 'materials' | 'patternAt' | 'rankOf'>,
  textures: Pick<TerrainTextureSet, 'groundFor'>,
): Promise<ReadonlyMap<string, GroundSwatch>> {
  const painted = rules.materials.filter((material) => material.tool !== null);
  const patterns = painted.map((material) => rules.patternAt(rules.rankOf(material.name), 0, 0));
  const colours = await loadPatternColours(
    { width: 0, height: 0, ground: { patterns, a: [], b: [] } },
    textures,
  );
  const swatches = new Map<string, GroundSwatch>();
  for (const [index, material] of painted.entries()) {
    const pattern = textures.groundFor?.(patterns[index] ?? '');
    if (pattern === undefined) continue;
    const { x, y } = patternSrcRect(pattern.coordsA, pattern.coordsB);
    swatches.set(material.name, {
      colour: colours?.[index],
      page: contentUrl(`/textures/${pattern.pageKey}.png`),
      x,
      y,
    });
  }
  return swatches;
}
