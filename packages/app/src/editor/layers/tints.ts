import { NO_TINT } from '@open-northland/editor/terrain';
import { TINT_NEUTRAL_CHANNEL } from '@open-northland/render';
import { Graphics } from 'pixi.js';
import type { CellGrid, CellRange } from './cells.js';
import { DIAMOND_CORNERS, nodeDiamond } from './grid.js';

const CHANNEL_MAX = 255;
const CHANNEL_SHIFTS = [16, 8, 0] as const;
/** „Barwy” marks each tinted cell with its tint over a light grey, in a dark rim. Editor design
 *  values. */
const MARK_GROUND = 0xc8c8c8;
const RIM = 0x14110c;
const RIM_WORLD_PX = 1.5;

/** The red, green and blue multipliers a `0xRRGGBB` colour of the table lays on the lit ground, a
 *  channel's value over the neutral one; unless it `brightens`, none past 1, as on a standing object. */
export function tintMultipliers(colour: number, brightens = true): readonly [number, number, number] {
  const [r = 1, g = 1, b = 1] = CHANNEL_SHIFTS.map((shift) => {
    const factor = ((colour >>> shift) & CHANNEL_MAX) / TINT_NEUTRAL_CHANNEL;
    return brightens ? factor : Math.min(factor, 1);
  });
  return [r, g, b];
}

/** `sample`, a `0xRRGGBB` colour, multiplied by the table's `colour` as the game multiplies the lit
 *  ground by it; unless it `brightens`, no channel passes its own, as on a standing object. */
export function tintedSample(sample: number, colour: number, brightens = true): number {
  const multipliers = tintMultipliers(colour, brightens);
  let tinted = 0;
  for (const [at, shift] of CHANNEL_SHIFTS.entries()) {
    const channel = ((sample >>> shift) & CHANNEL_MAX) * (multipliers[at] ?? 1);
    tinted |= Math.min(CHANNEL_MAX, Math.round(channel)) << shift;
  }
  return tinted;
}

export interface TintsLayer {
  readonly container: Graphics;
  /** Mark the tinted cells of `range`. */
  draw(range: CellRange): void;
  dispose(): void;
}

/**
 * „Barwy”: the diamond of each tinted cell's vertex, the hex the game's tint is
 * anchored on, in the cell's tint over a light grey, so the colour reads whatever the ground, drawn only
 * over the cells of the range it is given. `palette` is the game's table, null until it is read.
 */
export function createTintsLayer(
  cells: CellGrid,
  tints: Uint8Array,
  palette: () => readonly number[] | null,
): TintsLayer {
  const graphics = new Graphics();
  const corners = new Float32Array(2 * DIAMOND_CORNERS);
  return {
    container: graphics,
    draw({ c0, c1, r0, r1 }) {
      graphics.clear();
      const table = palette();
      if (table === null) return;
      for (let row = r0; row <= r1; row++) {
        for (let column = c0; column <= c1; column++) {
          const entry = tints[row * cells.width + column] ?? NO_TINT;
          if (entry === NO_TINT) continue;
          nodeDiamond(2 * column + (row & 1), 2 * row, cells, corners);
          graphics
            .poly(Array.from(corners))
            .fill(tintedSample(MARK_GROUND, table[entry] ?? 0))
            .stroke({ color: RIM, width: RIM_WORLD_PX });
        }
      }
    },
    dispose: () => graphics.destroy(),
  };
}
