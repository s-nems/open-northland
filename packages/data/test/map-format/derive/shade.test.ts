import { describe, expect, it } from 'vitest';
import { groundTable } from '../../../src/map-format/derive/ground.js';
import { shadeLane } from '../../../src/map-format/derive/shade.js';
import { GROUND_VIEW, groundMap, PATTERN } from '../../support/ground.js';

const SIDE = 6;
const TABLE = groundTable(GROUND_VIEW);

/** The shade lane of a 6 x 6 meadow map whose heights `heightAt` gives, with `border` cells. */
function shade(heightAt: (column: number, row: number) => number, border: readonly [number, number][] = []) {
  const map = groundMap(SIDE, SIDE, PATTERN.meadow);
  map.paint(PATTERN.border, border);
  const elevation = Array.from({ length: SIDE * SIDE }, (_, i) => heightAt(i % SIDE, Math.floor(i / SIDE)));
  return shadeLane({ ...map, elevation }, TABLE);
}

describe('slope shade', () => {
  it('is neutral on flat ground and black beside the border or where it reads off the map', () => {
    // The border cell (3, 2) blackens the vertices of its triangles: its own, the next one east and
    // the two below. Row 0, the left columns, the right end of the odd rows and the last two rows read
    // off the map.
    // biome-ignore format: one row of cells per line
    expect([...shade(() => 0, [[3, 2]])]).toEqual([
      0,   0,   0,   0,   0,   0,
      0, 127, 127, 127, 127,   0,
      0,   0, 127,   0,   0, 127,
      0, 127,   0,   0, 127,   0,
      0,   0,   0,   0,   0,   0,
      0,   0,   0,   0,   0,   0,
    ]);
  });

  it('weighs the fall below a cell, scales it by 3/2, truncates and compresses beyond 200 and 60', () => {
    // Heights rising by `k` a row give the even-row cell (3, 2) a weighted difference of
    // 3 * (-2k) + (2k - k) = -5k; rising by `k` a column, 3k + 2k on an even row and 3k + k on an odd
    // one, where the west of the south-west neighbour lies a column nearer.
    const atRow = (k: number, base = 0) => shade((_, row) => base + k * row)[2 * SIDE + 3];
    const atColumn = (k: number, row: number) => shade((column) => k * column)[row * SIDE + 3];
    expect([
      atRow(1),
      atRow(-1, 50),
      atRow(10),
      atRow(20),
      atRow(-11, 100),
      atRow(-20, 100),
      atRow(40),
      atRow(-40, 200),
      atColumn(2, 2),
      atColumn(2, 3),
    ]).toEqual([
      120, // 127 - 7.5, truncated toward zero
      134,
      58, // 127 - 75 = 52, eight below the dark knee: 60 - 8 / 4
      40, // 127 - 150 = -23: 60 - 83 / 4
      202, // 127 + 82 = 209: 200 + 9 / 4
      219, // 127 + 150 = 277: 200 + 77 / 4
      4, // the darkest shade
      255,
      142, // 127 + 3 * 10 / 2
      139, // 127 + 3 * 8 / 2
    ]);
  });
});
