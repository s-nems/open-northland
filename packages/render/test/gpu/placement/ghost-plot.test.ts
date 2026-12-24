import { describe, expect, it } from 'vitest';
import { plotOutlines } from '../../../src/gpu/placement/construction-plot.js';
import { heldOutline } from '../../../src/gpu/placement/ghost-plot.js';

type Outline = ReturnType<typeof plotOutlines>;

/** The loops' vertices whatever vertex each starts at. */
const vertices = (outline: Outline): string[][] =>
  outline.map((loop) => loop.map(({ u, v }) => `${u},${v}`).sort()).sort();

describe('heldOutline', () => {
  it('is the outline round the body on every node it is held on, on both kinds of row', () => {
    const body = (col: number, row: number) => [
      { col, row },
      { col: col + 1, row },
      { col, row: row + 1 },
      { col: col + 3, row: row + 4 },
    ];
    for (const [col, row] of [
      [10, 10],
      [11, 10],
      [10, 11],
      [241, 97],
    ] as const) {
      const cells = body(col, row);
      expect(vertices(heldOutline(cells))).toEqual(vertices(plotOutlines([{ cells }])));
    }
  });
});
