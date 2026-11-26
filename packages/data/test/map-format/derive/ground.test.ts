import { describe, expect, it } from 'vitest';
import { GROUND_LAND, GROUND_VOID, GROUND_WATER } from '../../../src/ground-lattice.js';
import { groundLatticeOf, groundTable, nodeKindsInBox } from '../../../src/map-format/derive/ground.js';
import { HALF_CELLS_PER_CELL } from '../../../src/schema/maps/terrain/file.js';
import { GROUND_VIEW, groundMap, PATTERN } from '../../support/ground.js';

describe('ground table', () => {
  it('reads a pattern’s kind, border and walking cost off its logic type', () => {
    const table = groundTable(GROUND_VIEW);
    expect(
      ['border', 'water', 'meadow', 'mountain', 'moor', 'lost'].map((name) => table.groundOf(name)),
    ).toEqual([
      { kind: GROUND_VOID, border: true, resistance: 0 },
      { kind: GROUND_WATER, border: false, resistance: 1 },
      { kind: GROUND_LAND, border: false, resistance: 2 },
      { kind: GROUND_LAND, border: false, resistance: 4 },
      { kind: GROUND_VOID, border: false, resistance: 3 },
      // A pattern the content lacks walks as land, as the collision treats it, at no cost.
      { kind: GROUND_LAND, border: false, resistance: 0 },
    ]);
  });
});

describe('node kinds in a box', () => {
  it('gives the nodes of a box the kinds of the whole lattice, from the cells around the box alone', () => {
    const width = 23;
    const height = 19;
    const nodeWidth = width * HALF_CELLS_PER_CELL;
    const nodeHeight = height * HALF_CELLS_PER_CELL;
    const map = groundMap(width, height, PATTERN.meadow);
    // Blocks of void and water whole, and one triangle of a cell in three of another pattern, so nodes
    // of every kind meet single triangles of the others.
    const block = (column: number, row: number) =>
      [0, 1, 2, 3].flatMap((dy) => [0, 1, 2, 3].map((dx) => [column + dx, row + dy] as const));
    map.paint(PATTERN.moor, block(3, 3));
    map.paint(PATTERN.water, block(12, 9));
    const others = [PATTERN.water, PATTERN.border, PATTERN.moor];
    for (let cell = 0; cell < width * height; cell += 3) {
      const lane = cell % 2 === 0 ? map.ground.a : map.ground.b;
      lane[cell] = others[cell % others.length] ?? PATTERN.water;
    }
    const table = groundTable(GROUND_VIEW);
    const { kinds } = groundLatticeOf(width, height, map.ground, table);
    // Boxes of 5 x 3 nodes over the whole map, so a box lies on every edge and far from each.
    const boxWidth = 5;
    const boxHeight = 3;
    const differing: number[] = [];
    for (let minHy = 0; minHy < nodeHeight; minHy += boxHeight) {
      for (let minHx = 0; minHx < nodeWidth; minHx += boxWidth) {
        const maxHx = Math.min(nodeWidth, minHx + boxWidth) - 1;
        const maxHy = Math.min(nodeHeight, minHy + boxHeight) - 1;
        const columns = maxHx - minHx + 1;
        const values = nodeKindsInBox(map, table, { minHx, maxHx, minHy, maxHy });
        for (const [at, value] of values.entries()) {
          const node = (minHy + Math.floor(at / columns)) * nodeWidth + minHx + (at % columns);
          if (kinds[node] !== value) differing.push(node);
        }
      }
    }
    expect(differing).toEqual([]);
    expect([...new Set(kinds)].sort()).toEqual([GROUND_WATER, GROUND_VOID, GROUND_LAND]);
  });
});
