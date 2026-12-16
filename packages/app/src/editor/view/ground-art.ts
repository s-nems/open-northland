import { contentUrl } from '@open-northland/content/url';
import type { TerrainTextureSet } from '@open-northland/render';

/** Where a picture of the ground draws a triangle from: a texture page and the triangle's three corners
 *  on it in page px, in the order of the triangle's corners on the map. */
export interface TriangleArt {
  readonly page: string;
  readonly corners: readonly number[];
}

/** The pages the renderer draws the map's ground from, for pictures of a few cells outside it. */
export interface GroundArt {
  /** Triangle `triangle` of the ground pattern `name`; none for a pattern the pages lack. */
  pattern(name: string, triangle: 'a' | 'b'): TriangleArt | undefined;
  /** Pair `pair` of the transition record `record` on triangle `triangle`; none for a record the pages
   *  lack. */
  overlay(record: string, pair: number, triangle: 'a' | 'b'): TriangleArt | undefined;
}

/** The art of `textures`, the original pages the content serves. */
export function groundArt(textures: Pick<TerrainTextureSet, 'groundFor' | 'transitionFor'>): GroundArt {
  const pageOf = (key: string): string => contentUrl(`/textures/${key}.png`);
  return {
    pattern(name, triangle) {
      const pattern = textures.groundFor?.(name);
      if (pattern === undefined) return undefined;
      return { page: pageOf(pattern.pageKey), corners: triangle === 'a' ? pattern.coordsA : pattern.coordsB };
    },
    overlay(record, pair, triangle) {
      const transition = textures.transitionFor?.(record);
      const corners = (triangle === 'a' ? transition?.coordsA : transition?.coordsB)?.[pair];
      if (transition === undefined || corners === undefined) return undefined;
      return { page: pageOf(transition.pageKey), corners };
    },
  };
}
