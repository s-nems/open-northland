import type { MaterialTable } from '@open-northland/data/map-format';
import {
  averagePatternColour,
  cellColoursFromGround,
  dominantGroupColour,
  patternSrcRect,
  type SceneGround,
  type SceneTerrain,
  type TerrainTextureSet,
} from '@open-northland/render';
import { fetchImageData } from '../net.js';

/**
 * The minimap's ground-colour binding for a decoded map: one `0xRRGGBB` per cell, averaged from the real
 * terrain texture pages the map's `ground` lanes point at.
 *
 * Observed: the original generates its in-game minimap dynamically, and the shipped per-map `minimap.pcx`
 * is a map-selection card, sometimes a painted scene, so it cannot serve in-game. This module owns only
 * the browser fetch; the pure join halves live in `@open-northland/render`.
 */

/** Fetch a served ground page PNG and read its pixels back (browser-only - canvas 2D readback).
 *  A missing page returns null, which leaves its patterns without a colour. */
async function fetchPagePixels(
  pageKey: string,
): Promise<{ rgba: Uint8ClampedArray; w: number; h: number } | null> {
  const image = await fetchImageData(`/textures/${pageKey}.png`);
  return image === null ? null : { rgba: image.data, w: image.width, h: image.height };
}

/**
 * The mean colour of each ground pattern a decoded map's `ground` lanes name, in their order, or null
 * when the map carries no ground lanes or texture set. A pattern whose page is missing has none. One
 * fetch per referenced page, one mean per distinct pattern.
 */
export async function loadPatternColours(
  terrain: SceneTerrain,
  textures: Pick<TerrainTextureSet, 'groundFor'> | undefined,
): Promise<readonly (number | undefined)[] | null> {
  const ground = terrain.ground;
  const groundFor = textures?.groundFor;
  if (ground === undefined || groundFor === undefined) return null;
  const patterns = ground.patterns.map((name) => groundFor(name));
  const pageKeys = new Set<string>();
  for (const p of patterns) {
    if (p !== undefined) pageKeys.add(p.pageKey);
  }
  const pages = new Map<string, { rgba: Uint8ClampedArray; w: number; h: number }>();
  await Promise.all(
    [...pageKeys].map(async (key) => {
      const px = await fetchPagePixels(key);
      if (px !== null) pages.set(key, px);
    }),
  );
  return patterns.map((p) => {
    if (p === undefined) return undefined;
    const page = pages.get(p.pageKey);
    if (page === undefined) return undefined;
    return averagePatternColour(page.rgba, page.w, page.h, patternSrcRect(p.coordsA, p.coordsB));
  });
}

/** Each cell's minimap colour from its ground pattern's mean colour, or null without ground lanes or
 *  pattern colours. */
export function cellColoursOf(
  terrain: SceneTerrain,
  patternColours: readonly (number | undefined)[] | null,
): Uint32Array | null {
  if (patternColours === null || terrain.ground === undefined) return null;
  return cellColoursFromGround(terrain.ground, terrain.width * terrain.height, (i) => patternColours[i]);
}

/** A map's ground colours read from its pattern pages. */
export interface MapGroundColours {
  /** Per cell, as {@link cellColoursOf} gives them; null without ground lanes or pattern colours. */
  readonly cells: Uint32Array | null;
  /** The backdrop past the map's edge: the mean colour of the ground material most of the map's
   *  triangles hold, the void of the map's frame left out; undefined without one. */
  readonly backdrop: number | undefined;
}

export const NO_GROUND_COLOURS: MapGroundColours = { cells: null, backdrop: undefined };

/**
 * Read a decoded map's ground colours once at load. A cell without a colour takes the typeId palette,
 * one placeholder colour on a map, which carries no typeIds.
 */
export async function loadMapGroundColours(
  terrain: SceneTerrain,
  textures: Pick<TerrainTextureSet, 'groundFor'> | undefined,
  materials: MaterialTable | null,
): Promise<MapGroundColours> {
  const patternColours = await loadPatternColours(terrain, textures);
  const ground = terrain.ground;
  if (patternColours === null || ground === undefined) return NO_GROUND_COLOURS;
  return {
    cells: cellColoursOf(terrain, patternColours),
    backdrop: materials === null ? undefined : backdropColour(ground, patternColours, materials),
  };
}

function backdropColour(
  ground: SceneGround,
  patternColours: readonly (number | undefined)[],
  materials: MaterialTable,
): number | undefined {
  const voidMaterial = materials.names.length - 1;
  const materialOf = ground.patterns.map((name) => materials.materialOf(name));
  return dominantGroupColour(
    ground,
    (pattern) => patternColours[pattern],
    (pattern) => {
      const material = materialOf[pattern];
      return material === voidMaterial ? undefined : material;
    },
  );
}
