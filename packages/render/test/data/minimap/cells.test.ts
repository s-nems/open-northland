import { describe, expect, it } from 'vitest';
import {
  buildMinimapCellField,
  minimapCellFieldState,
  relaidMinimapCellField,
} from '../../../src/data/minimap/cells.js';
import { MINIMAP_DEPOSIT_KINDS } from '../../../src/data/minimap/scene.js';
import { changedMinimapTiles, changedMinimapTilesOf } from '../../../src/data/minimap/style.js';
import type { CellBox } from '../../../src/data/terrain/cell-box.js';

/** A map wide and tall enough that a change near its middle reaches none of its edges. */
const WIDTH = 90;
const HEIGHT = 140;
const CELLS = WIDTH * HEIGHT;
const SEED = 7;
const EDITS = 40;
const MAX_HEIGHT = 250;
const PX_W = 400;
const PX_H = 240;
/** The most cells a box spans either way, and a lake's side. */
const BOX_SPAN = 12;
const LAKE = 9;

/** A seeded draw of a whole number below `n`. */
function drawsOf(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % n;
  };
}

/** Lanes of a varied map: hills, a lake, woods, ore and baked light. */
function lanesOf(draw: (n: number) => number) {
  const water = new Float32Array(CELLS);
  for (let row = 60; row < 60 + LAKE; row++)
    for (let col = 40; col < 40 + LAKE; col++) water[row * WIDTH + col] = 1;
  return {
    typeIds: Array.from({ length: CELLS }, () => draw(4)),
    elevation: Uint8Array.from({ length: CELLS }, (_, cell) => (cell % WIDTH) + draw(20)),
    brightness: Uint8Array.from({ length: CELLS }, () => 100 + draw(60)),
    water,
    deepWater: new Float32Array(CELLS),
    forest: Float32Array.from({ length: CELLS }, () => draw(3) / 2),
    depositKind: Uint8Array.from({ length: CELLS }, () => draw(MINIMAP_DEPOSIT_KINDS.length + 1)),
    depositDensity: Float32Array.from({ length: CELLS }, () => draw(5) / 4),
  };
}

const COLOURS = [0x426f32, 0x8a7a5a, 0x9a9a90, 0x3a6aa0];

describe('relaidMinimapCellField', () => {
  it('lays the field again over random edits as the whole field of the edited scene', () => {
    const draw = drawsOf(SEED);
    const lanes = lanesOf(draw);
    const scene = {
      width: WIDTH,
      height: HEIGHT,
      colourOfCell: (cell: number, typeId: number) => (COLOURS[typeId] ?? 0) + (cell % 3),
      ...lanes,
    };
    const state = minimapCellFieldState(scene);
    for (let edit = 0; edit < EDITS; edit++) {
      const minCol = draw(WIDTH);
      const minRow = draw(HEIGHT);
      const box: CellBox = {
        minCol,
        minRow,
        maxCol: Math.min(WIDTH - 1, minCol + draw(BOX_SPAN)),
        maxRow: Math.min(HEIGHT - 1, minRow + draw(BOX_SPAN)),
      };
      const kind = draw(5);
      let waterChanged = false;
      for (let row = box.minRow; row <= box.maxRow; row++) {
        for (let col = box.minCol; col <= box.maxCol; col++) {
          const cell = row * WIDTH + col;
          if (kind === 0) lanes.typeIds[cell] = draw(4);
          else if (kind === 1) lanes.forest[cell] = draw(3) / 2;
          else if (kind === 2) {
            lanes.water[cell] = draw(2);
            lanes.deepWater[cell] = draw(2);
            waterChanged = true;
          } else if (kind === 3) lanes.depositKind[cell] = draw(MINIMAP_DEPOSIT_KINDS.length + 1);
          // Heights traded between two cells keep the mean; the others change it.
          else if (col < box.maxCol && draw(2) === 0) {
            const next = cell + 1;
            const here = lanes.elevation[cell] ?? 0;
            lanes.elevation[cell] = lanes.elevation[next] ?? 0;
            lanes.elevation[next] = here;
          } else if (edit % 4 === 0) lanes.elevation[cell] = draw(MAX_HEIGHT);
        }
      }
      const before = state.field.slice();
      const change = relaidMinimapCellField(state, scene, box, waterChanged);
      const whole = buildMinimapCellField(scene);
      expect(state.field).toEqual(whole);
      expect(changedMinimapTilesOf(scene, change, state.field, PX_W, PX_H)).toEqual(
        changedMinimapTiles(scene, before, whole, PX_W, PX_H),
      );
    }
  });

  it('lays only the cells near a change that keeps the mean height', () => {
    const lanes = lanesOf(drawsOf(SEED));
    const scene = { width: WIDTH, height: HEIGHT, colourOfCell: () => COLOURS[0] ?? 0, ...lanes };
    const state = minimapCellFieldState(scene);
    const box = { minCol: 45, maxCol: 46, minRow: 100, maxRow: 101 };
    lanes.forest[100 * WIDTH + 45] = 1;
    const change = relaidMinimapCellField(state, scene, box, false);
    expect(change.box.maxCol - change.box.minCol).toBeLessThan(WIDTH - 1);
    expect(change.box.maxRow - change.box.minRow).toBeLessThan(HEIGHT - 1);
    expect(state.field).toEqual(buildMinimapCellField(scene));
  });
});
