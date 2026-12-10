import { TILE_HALF_H, TILE_HALF_W } from '../projection/iso.js';
import type { SceneGround } from '../scene/terrain-scene.js';
import { type CellBox, growBox } from '../terrain/cell-box.js';

/**
 * The minimap's world bounds and preview size, and the ground-lane → cell-colour join its raster samples.
 * Named approximation: a cell takes the mean texel of its two triangles' pattern rects, ignoring
 * transition overlays; `rasterizeMinimap` then lights the raster from the elevation and `embr` lanes.
 */

/** The world-space (projected px, pre-camera) axis-aligned bounds of a whole terrain grid. */
export interface WorldBounds {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The world box covering every cell diamond of a `mapW × mapH` cell grid: centres span
 * `x ∈ [0, (2·mapW−1)·TILE_HALF_W]` and `y ∈ [0, (mapH−1)·TILE_HALF_H]`, and each diamond extends
 * ±TILE_HALF_W / ±TILE_HALF_H around its centre.
 */
export function terrainWorldBounds(mapW: number, mapH: number): WorldBounds {
  return {
    minX: -TILE_HALF_W,
    minY: -TILE_HALF_H,
    width: (2 * mapW + 1) * TILE_HALF_W,
    height: (mapH + 1) * TILE_HALF_H,
  };
}

/** The cell grid the raster samples - the `SceneTerrain` sub-shape it actually reads. */
export interface TerrainCells {
  readonly width: number;
  readonly height: number;
  /** A synthetic grid's typeIds, which colour a cell no ground pattern colours. */
  readonly typeIds?: readonly number[] | undefined;
}

/** The menu map-preview raster cap (px). */
const MAP_PREVIEW_MAX_WIDTH = 720;
const MAP_PREVIEW_MAX_HEIGHT = 420;

/** Aspect preserved, min 1 px. */
export function mapPreviewSize(
  mapW: number,
  mapH: number,
): { readonly width: number; readonly height: number } {
  const bounds = terrainWorldBounds(mapW, mapH);
  const scale = Math.min(MAP_PREVIEW_MAX_WIDTH / bounds.width, MAP_PREVIEW_MAX_HEIGHT / bounds.height);
  return {
    width: Math.max(1, Math.round(bounds.width * scale)),
    height: Math.max(1, Math.round(bounds.height * scale)),
  };
}

/** Sentinel above any `0xRRGGBB` marking "no lane colour - fall back to the typeId palette". */
export const MINIMAP_CELL_UNRESOLVED = 0x1000000;

/**
 * Mean RGB (`0xRRGGBB`) of a page rect, or undefined for a degenerate/out-of-bounds rect. Fully
 * transparent texels are skipped (page corners outside the pattern's triangles).
 */
export function averagePatternColour(
  rgba: Uint8ClampedArray | Uint8Array,
  imgW: number,
  imgH: number,
  rect: { x: number; y: number; w: number; h: number },
): number | undefined {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const x1 = Math.min(imgW, rect.x + rect.w);
  const y1 = Math.min(imgH, rect.y + rect.h);
  for (let y = Math.max(0, rect.y); y < y1; y++) {
    for (let x = Math.max(0, rect.x); x < x1; x++) {
      const o = (y * imgW + x) * 4;
      if ((rgba[o + 3] ?? 0) === 0) continue;
      r += rgba[o] ?? 0;
      g += rgba[o + 1] ?? 0;
      b += rgba[o + 2] ?? 0;
      n++;
    }
  }
  if (n === 0) return undefined;
  return (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n);
}

const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const CHANNEL = 0xff;

/**
 * The colour of the group of patterns the most triangles of `ground` hold: the mean of its patterns'
 * colours, each weighted by its triangles. A pattern without a colour or a group counts for none;
 * undefined when no triangle counts.
 */
export function dominantGroupColour(
  ground: SceneGround,
  colourOfPattern: (index: number) => number | undefined,
  groupOfPattern: (index: number) => number | undefined,
): number | undefined {
  const triangles = new Uint32Array(ground.patterns.length);
  for (const lane of [ground.a, ground.b]) {
    for (let cell = 0; cell < lane.length; cell++) {
      const pattern = lane[cell] ?? 0;
      if (pattern >= 0 && pattern < triangles.length) triangles[pattern] = (triangles[pattern] ?? 0) + 1;
    }
  }
  const groups = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (const [pattern, count] of triangles.entries()) {
    const colour = colourOfPattern(pattern);
    const group = groupOfPattern(pattern);
    if (count === 0 || colour === undefined || group === undefined) continue;
    const sum = groups.get(group) ?? { count: 0, r: 0, g: 0, b: 0 };
    sum.count += count;
    sum.r += ((colour >> RED_SHIFT) & CHANNEL) * count;
    sum.g += ((colour >> GREEN_SHIFT) & CHANNEL) * count;
    sum.b += (colour & CHANNEL) * count;
    groups.set(group, sum);
  }
  let best: { count: number; r: number; g: number; b: number } | undefined;
  for (const sum of groups.values()) if (best === undefined || sum.count > best.count) best = sum;
  if (best === undefined) return undefined;
  const mean = (channel: number): number => Math.round(channel / (best?.count ?? 1));
  return (mean(best.r) << RED_SHIFT) | (mean(best.g) << GREEN_SHIFT) | mean(best.b);
}

/**
 * Join the ground lanes onto per-pattern colours: each cell mixes its triangle-A and triangle-B
 * pattern colours (mean when both resolve), {@link MINIMAP_CELL_UNRESOLVED} when neither does.
 */
export function cellColoursFromGround(
  ground: SceneGround,
  cellCount: number,
  colourOfPattern: (index: number) => number | undefined,
): Uint32Array {
  const out = new Uint32Array(cellCount);
  for (let cell = 0; cell < cellCount; cell++) out[cell] = cellColour(ground, cell, colourOfPattern);
  return out;
}

/**
 * Rewrite `box`'s cells of `cells`, the {@link cellColoursFromGround} of a map `width` cells wide, after
 * its ground lanes changed there; a box reaching past the map is clipped to it.
 */
export function writeCellColoursInBox(
  ground: SceneGround,
  width: number,
  box: CellBox,
  colourOfPattern: (index: number) => number | undefined,
  cells: Uint32Array,
): void {
  const clipped = growBox(box, 0, width, cells.length / width);
  for (let row = clipped.minRow; row <= clipped.maxRow; row++) {
    for (let col = clipped.minCol; col <= clipped.maxCol; col++) {
      const cell = row * width + col;
      cells[cell] = cellColour(ground, cell, colourOfPattern);
    }
  }
}

function cellColour(
  ground: SceneGround,
  cell: number,
  colourOfPattern: (index: number) => number | undefined,
): number {
  const a = colourOfPattern(ground.a[cell] ?? -1);
  const b = colourOfPattern(ground.b[cell] ?? -1);
  if (a === undefined || b === undefined) return a ?? b ?? MINIMAP_CELL_UNRESOLVED;
  const r = ((((a >> 16) & 0xff) + ((b >> 16) & 0xff)) / 2) | 0;
  const g = ((((a >> 8) & 0xff) + ((b >> 8) & 0xff)) / 2) | 0;
  const bl = (((a & 0xff) + (b & 0xff)) / 2) | 0;
  return (r << 16) | (g << 8) | bl;
}

/**
 * The minimap cell-colour precedence: a baked ground-lane colour (below
 * {@link MINIMAP_CELL_UNRESOLVED}) wins, else the per-typeId `colourOfType` fills in. A null or absent
 * colour table degrades every cell to `colourOfType`.
 */
export function cellColourResolver(
  cellColours: ArrayLike<number> | null | undefined,
  colourOfType: (typeId: number) => number,
): (cell: number, typeId: number) => number {
  if (cellColours === null || cellColours === undefined) {
    return (_cell, typeId) => colourOfType(typeId);
  }
  return (cell, typeId) => {
    const colour = cellColours[cell] ?? MINIMAP_CELL_UNRESOLVED;
    return colour < MINIMAP_CELL_UNRESOLVED ? colour : colourOfType(typeId);
  };
}
