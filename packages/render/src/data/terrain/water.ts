import { TILE_HALF_H, TILE_HALF_W } from '../projection/index.js';
import type { SceneGround } from '../scene/index.js';
import { type CellBox, growBox } from './cell-box.js';
import { clampedCellAt } from './cell-field.js';
import { appendedNames } from './dictionary.js';
import { nodeCell } from './tessellation.js';

/**
 * The water surface the ground shader animates and shades - an Open Northland enhancement; the
 * original's water is a static ground texture plus animated foam decor.
 *
 * The mask keys off the map's own ground-pattern names (`empa`/`empb` → `eapd`), the one signal
 * authoritative on every textured map. Not the `lmms` lane: probed on the owned copies it carries the
 * same bands across plain meadow on waterless maps, so keying off it would bob grass.
 */

/** A terrain-mesh node's water value in [0, 1]. */
export type WaterNodeFn = (hx: number, hy: number) => number;

/** A cell's water value in [0, 1], the grid clamped at its edges. */
export type WaterCellFn = (col: number, row: number) => number;

/**
 * The per-node water inputs of a map's ground mesh: `wave` is the swell amplitude factor (0 = still
 * ground), `surface` the node cell's water fraction (the shading mask), `deep` its fraction drawn with
 * a deep-water pattern (0 on shallows and land), `shore` the mean water fraction over the node's 3×3
 * cells (0 inland, 1 on open water, about 0.5 at the painted shoreline).
 */
export interface WaterField {
  readonly wave: WaterNodeFn;
  readonly surface: WaterNodeFn;
  readonly deep: WaterNodeFn;
  readonly shore: WaterNodeFn;
  /** {@link surface} by cell, for a per-frame reader that must not allocate a node's cell. */
  readonly surfaceCell: WaterCellFn;
}

const STILL: WaterNodeFn = () => 0;

/** Cells in a node's 3×3 neighbourhood. */
const NEIGHBOURHOOD_CELLS = 9;

/** A cell's water fraction is a whole number of halves: one of its two triangles, or both. */
const HALVES = 2;
/** The shore, a neighbourhood's mean of halves, is a whole number of these steps. */
const SHORE_STEPS = HALVES * NEIGHBOURHOOD_CELLS;

/**
 * How {@link waterCode} packs a node's water into one integer: wave, surface and deep in halves at their
 * shifts, two bits each, and the shore's step count from `shoreShift`.
 */
export const WATER_CODE = {
  halves: HALVES,
  halfMask: 0b11,
  surfaceShift: 2,
  deepShift: 4,
  shoreShift: 6,
} as const;

/** The shore value of each step count, as a {@link WaterGrid} stores it: the f32 of the mean. */
export const SHORE_VALUES: readonly number[] = Array.from({ length: SHORE_STEPS + 1 }, (_, steps) =>
  Math.fround(steps / HALVES / NEIGHBOURHOOD_CELLS),
);

/** Node (`hx`, `hy`)'s water in `field` as one integer; {@link SHORE_VALUES} and the halves unpack it to
 *  the exact values the field gives. */
export function waterCode(field: WaterField, hx: number, hy: number): number {
  const halves = (value: number): number => Math.round(value * HALVES);
  return (
    halves(field.wave(hx, hy)) |
    (halves(field.surface(hx, hy)) << WATER_CODE.surfaceShift) |
    (halves(field.deep(hx, hy)) << WATER_CODE.deepShift) |
    (Math.round(field.shore(hx, hy) * SHORE_STEPS) << WATER_CODE.shoreShift)
  );
}

/** `code` as land paint takes it: the wave and the shore's swash, no water surface or depth. */
export function landWaterCode(code: number): number {
  const { halfMask, surfaceShift, deepShift } = WATER_CODE;
  return code & ~((halfMask << surfaceShift) | (halfMask << deepShift));
}

/** Shared so land maps allocate nothing. */
export const NO_WATER: WaterField = {
  wave: STILL,
  surface: STILL,
  deep: STILL,
  shore: STILL,
  surfaceCell: STILL,
};

/** A ground pattern drawing water surface, by `EditName` ('water 01', 'block water …',
 *  'block water shallow …' across the owned corpus). */
const WATER_PATTERN_NAME = /water/i;

/** The authored shallow-water family, keyed by `EditName` ('block water shallow …'): the map painter's
 *  own depth split, drawn with its lighter texture. Every other water pattern counts as deep. The name
 *  is the only signal a `SceneGround` carries; the `water bright` edit group the IR also records would
 *  additionally catch `water Bright 01`, which no shipped map's ground dictionary uses. */
const SHALLOW_PATTERN_NAME = /shallow/i;

/** Whether a ground pattern or transition overlay of this name paints water, so takes the water shading. */
export const paintsWater = (name: string): boolean => WATER_PATTERN_NAME.test(name);

/** A map's per-cell water fractions over each cell's two triangles: 1 = both, 0.5 = one, 0 = neither. */
export interface WaterCellFractions {
  /** Drawn with any water pattern. */
  readonly water: Float32Array;
  /** Drawn with a deep (non-shallow) water pattern. */
  readonly deep: Float32Array;
}

/** Per name of a ground pattern dictionary, 1 where the pattern paints water, and 1 where it paints
 *  deep water. */
interface PatternWater {
  readonly names: string[];
  readonly water: number[];
  readonly deep: number[];
}

const noPatterns = (): PatternWater => ({ names: [], water: [], deep: [] });

/** Extend `flags` over the names a grown dictionary added since. */
function classifyPatterns(flags: PatternWater, patterns: readonly string[]): void {
  for (const name of appendedNames(flags.names, patterns)) {
    const water = paintsWater(name) ? 1 : 0;
    flags.water.push(water);
    flags.deep.push(water === 1 && !SHALLOW_PATTERN_NAME.test(name) ? 1 : 0);
  }
}

/** Whether a cell of the ground draws water. */
function drawsWater(flags: PatternWater, ground: SceneGround): boolean {
  for (let i = 0; i < ground.a.length; i++) {
    if (flags.water[ground.a[i] ?? -1] === 1 || flags.water[ground.b[i] ?? -1] === 1) return true;
  }
  return false;
}

/** Write `box`'s cells of `fractions` from the ground lanes; returns how many cells drawing water the
 *  box gained, negative when it lost some. */
function writeFractions(
  fractions: WaterCellFractions,
  flags: PatternWater,
  ground: SceneGround,
  width: number,
  box: CellBox,
): number {
  let gained = 0;
  for (let row = box.minRow; row <= box.maxRow; row++) {
    for (let col = box.minCol; col <= box.maxCol; col++) {
      const i = row * width + col;
      const a = ground.a[i] ?? -1;
      const b = ground.b[i] ?? -1;
      const before = fractions.water[i] ?? 0;
      const water = ((flags.water[a] ?? 0) + (flags.water[b] ?? 0)) / 2;
      fractions.water[i] = water;
      fractions.deep[i] = ((flags.deep[a] ?? 0) + (flags.deep[b] ?? 0)) / 2;
      gained += (water > 0 ? 1 : 0) - (before > 0 ? 1 : 0);
    }
  }
  return gained;
}

/** The per-cell water fractions of a map's ground lanes, or `undefined` when no cell draws water. */
export function waterCellFractions(
  ground: SceneGround | undefined,
  width: number,
  height: number,
): WaterCellFractions | undefined {
  if (ground === undefined || width <= 0 || height <= 0) return undefined;
  const fractions = { water: new Float32Array(width * height), deep: new Float32Array(width * height) };
  const flags = noPatterns();
  classifyPatterns(flags, ground.patterns);
  const box = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
  // A dictionary may name water no cell draws - still a land map.
  return writeFractions(fractions, flags, ground, width, box) > 0 ? fractions : undefined;
}

/**
 * A map's water field over arrays it keeps, so a region edit of the ground recomputes its box in place
 * and every holder of {@link field} reads the edit.
 */
export class WaterGrid {
  readonly field: WaterField;
  private readonly fractions: WaterCellFractions;
  /** Per cell, the minimum water fraction over its 3×3 neighbourhood: the node's swell amplitude. */
  private readonly amp: Float32Array;
  /** Per cell, the mean water fraction over its 3×3 neighbourhood. */
  private readonly shore: Float32Array;
  private flags = noPatterns();
  private waterCells = 0;

  /** The whole map's water, from its ground lanes; null on a land map, which allocates nothing. */
  static of(ground: SceneGround, width: number, height: number): WaterGrid | null {
    const flags = noPatterns();
    classifyPatterns(flags, ground.patterns);
    if (!drawsWater(flags, ground)) return null;
    const grid = new WaterGrid(width, height);
    grid.flags = flags;
    grid.update(ground, { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 });
    return grid;
  }

  /** A map drawing no water yet. */
  static blank(width: number, height: number): WaterGrid {
    return new WaterGrid(width, height);
  }

  private constructor(
    private readonly width: number,
    private readonly height: number,
  ) {
    const cells = width * height;
    this.fractions = { water: new Float32Array(cells), deep: new Float32Array(cells) };
    this.amp = new Float32Array(cells);
    this.shore = new Float32Array(cells);
    // Surface and depth take the node's own cell, like the brightness lane: the varying then fades each
    // across the coast triangle instead of stepping at the node.
    const surfaceCell = this.cellValue(this.fractions.water);
    this.field = {
      wave: nodeValue(this.cellValue(this.amp)),
      surface: nodeValue(surfaceCell),
      deep: nodeValue(this.cellValue(this.fractions.deep)),
      shore: nodeValue(this.cellValue(this.shore)),
      surfaceCell,
    };
  }

  /** Whether any cell draws water. */
  get any(): boolean {
    return this.waterCells > 0;
  }

  /** Recompute `box`'s cells, within the map, after the ground lanes changed there, and the neighbourhood
   *  they reach. The pattern dictionary may have grown at its end since the last update. */
  update(ground: SceneGround, box: CellBox): void {
    classifyPatterns(this.flags, ground.patterns);
    this.waterCells += writeFractions(this.fractions, this.flags, ground, this.width, box);
    this.neighbourhood(growBox(box, 1, this.width, this.height));
  }

  // Node amplitude = the minimum water fraction over the node's 3×3 cell neighbourhood, so any node a
  // land triangle can reach stays exactly still and the coastline never warps. The shader's varying
  // interpolation ramps the band between them across one triangle. The shore is the same
  // neighbourhood's mean, which ramps across the coast on both sides of the painted line.
  private neighbourhood(box: CellBox): void {
    const at = clampedCellAt(this.fractions.water, this.width, this.height);
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let col = box.minCol; col <= box.maxCol; col++) {
        let min = 1;
        let sum = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const v = at(col + dc, row + dr);
            if (v < min) min = v;
            sum += v;
          }
        }
        this.amp[row * this.width + col] = min;
        this.shore[row * this.width + col] = sum / NEIGHBOURHOOD_CELLS;
      }
    }
  }

  private cellValue(values: Float32Array): WaterCellFn {
    const { width, height } = this;
    return (col, row) => {
      const c = col < 0 ? 0 : col >= width ? width - 1 : col;
      const r = row < 0 ? 0 : row >= height ? height - 1 : row;
      return values[r * width + c] ?? 0;
    };
  }
}

function nodeValue(atCell: WaterCellFn): WaterNodeFn {
  return (hx, hy) => {
    const [col, row] = nodeCell(hx, hy);
    return atCell(col, row);
  };
}

/**
 * `field`'s water surface at world px (`x`, `y`) on the unlifted water plane, blended across the
 * staggered cell centres around it, so an overlay fading by it thins out over the last cell before a
 * shore instead of stepping.
 */
export function waterSurfaceAt(field: WaterField, x: number, y: number): number {
  const fy = y / TILE_HALF_H;
  const r0 = Math.floor(fy);
  const tr = fy - r0;
  return rowSurface(field, x, r0) * (1 - tr) + rowSurface(field, x, r0 + 1) * tr;
}

/** Blend of row `r`'s two cell centres either side of `x`; cell `c` of row `r` centres at
 *  `(2c + (r & 1)) * TILE_HALF_W`. */
function rowSurface(field: WaterField, x: number, r: number): number {
  const fc = (x / TILE_HALF_W - (r & 1)) / 2;
  const c0 = Math.floor(fc);
  const tc = fc - c0;
  return field.surfaceCell(c0, r) * (1 - tc) + field.surfaceCell(c0 + 1, r) * tc;
}
