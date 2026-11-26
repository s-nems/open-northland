import type { GroundRules } from '@open-northland/editor/terrain';
import type { TerrainTextureSet } from '@open-northland/render';
import { loadPatternColours } from '../../../content/map/minimap-ground.js';

/**
 * The colour of each material a tool paints, as the ground's pages give it: the mean of the pattern
 * the material takes at the map's first cell. A material whose page is missing has none.
 */
export async function loadGroundSwatches(
  rules: GroundRules,
  textures: Pick<TerrainTextureSet, 'groundFor'>,
): Promise<ReadonlyMap<string, number>> {
  const painted = rules.materials.filter((material) => material.tool !== null);
  const patterns = painted.map((material) => rules.patternAt(rules.rankOf(material.name), 0, 0));
  const colours = await loadPatternColours(
    { width: 0, height: 0, ground: { patterns, a: [], b: [] } },
    textures,
  );
  const swatches = new Map<string, number>();
  for (const [index, material] of painted.entries()) {
    const colour = colours?.[index];
    if (colour !== undefined) swatches.set(material.name, colour);
  }
  return swatches;
}
