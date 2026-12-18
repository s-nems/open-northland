import { interiorTriangle, type Region, regionTriangleRank } from '@open-northland/editor/model';
import { type GroundRules, TRIANGLES } from '@open-northland/editor/terrain';
import type { GroundSwatch } from '../../../view/ground-swatches.js';

/** The colour a ground the map's pages give none is drawn in, a mid grey. An editor design value. */
const UNREAD_GROUND = 0x808080;

/** Each triangle's colour in `region`, `0xRRGGBB` at `cell * TRIANGLES + slot` (A, then B): its
 *  material's, the lowest-priority one of its corners. A triangle that reaches past the region holds 0. */
export function regionColours(
  region: Region,
  rules: GroundRules,
  swatches: ReadonlyMap<string, GroundSwatch>,
): Uint32Array {
  const ranks = region.names.materials.map((name) => rules.rankOf(name));
  const out = new Uint32Array(region.columns * region.rows * TRIANGLES);
  for (let row = 0; row < region.rows; row++) {
    for (let column = 0; column < region.columns; column++) {
      for (const [slot, triangle] of (['a', 'b'] as const).entries()) {
        if (!interiorTriangle(region, row, column, triangle)) continue;
        const rank = regionTriangleRank(region, ranks, row, column, triangle);
        const name = rules.materials[rank]?.name ?? '';
        out[(row * region.columns + column) * TRIANGLES + slot] = swatches.get(name)?.colour ?? UNREAD_GROUND;
      }
    }
  }
  return out;
}
