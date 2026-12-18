import {
  IN_SET,
  interiorTriangle,
  type Region,
  regionTriangleRank,
  regionVertex,
  TRIANGLE_CORNERS,
  vertexIndexAt,
} from '@open-northland/editor/model';
import {
  type GroundRules,
  type RegionBackground,
  regionBackground,
  TRIANGLES,
  withoutBackground,
} from '@open-northland/editor/terrain';
import type { GroundSwatch } from '../../../view/ground-swatches.js';

/** What stands for a colour on a triangle the ghost leaves undrawn: no `0xRRGGBB`. */
export const UNDRAWN_TRIANGLE = 0xff000000;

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

/** `colours` with {@link UNDRAWN_TRIANGLE} on each triangle between three vertices of `background`,
 *  which a paste „Bez tła” leaves as the map has it. */
function coloursWithoutBackground(
  region: Region,
  colours: Uint32Array,
  background: RegionBackground,
): Uint32Array {
  const out = colours.slice();
  for (let row = 0; row < region.rows; row++) {
    for (let column = 0; column < region.columns; column++) {
      const [u, v] = regionVertex(region, row, column);
      for (const [slot, triangle] of (['a', 'b'] as const).entries()) {
        if (!interiorTriangle(region, row, column, triangle)) continue;
        const whole = TRIANGLE_CORNERS[triangle].every(
          ([du, dv]) => background.vertices[vertexIndexAt(region, u + du, v + dv)] === IN_SET,
        );
        if (whole) out[(row * region.columns + column) * TRIANGLES + slot] = UNDRAWN_TRIANGLE;
      }
    }
  }
  return out;
}

/** What a paste „Bez tła” reads of the regions it is asked about, each found once per region. */
export interface BareRegions {
  /** The region's background; null for a region with none to leave out. */
  backgroundOf(region: Region): RegionBackground | null;
  /** What the ghost draws: the region without what stands on its background, and its colours without
   *  the background's triangles. */
  ghostOf(
    region: Region,
    background: RegionBackground,
  ): { readonly region: Region; readonly colours: Uint32Array };
  /** The grounds' colours changed: the ghosts are drawn anew. */
  recolour(): void;
}

export function createBareRegions(coloursOf: (region: Region) => Uint32Array): BareRegions {
  const backgrounds = new WeakMap<Region, RegionBackground | null>();
  let ghosts = new WeakMap<Region, ReturnType<BareRegions['ghostOf']>>();
  return {
    backgroundOf(region) {
      let known = backgrounds.get(region);
      if (known === undefined) {
        known = regionBackground(region);
        backgrounds.set(region, known);
      }
      return known;
    },
    ghostOf(region, background) {
      let known = ghosts.get(region);
      if (known === undefined) {
        known = {
          region: withoutBackground(region, background),
          colours: coloursWithoutBackground(region, coloursOf(region), background),
        };
        ghosts.set(region, known);
      }
      return known;
    },
    recolour() {
      ghosts = new WeakMap();
    },
  };
}
