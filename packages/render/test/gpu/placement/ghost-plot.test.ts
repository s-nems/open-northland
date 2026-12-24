import { describe, expect, it } from 'vitest';
import { plotOutlines } from '../../../src/gpu/placement/construction-plot.js';
import { heldOutline } from '../../../src/gpu/placement/ghost-plot.js';

/** Nodes on both kinds of row, at the map's edge and where a coordinate gains a digit. */
const ANCHORS = [
  { col: 0, row: 0 },
  { col: 1, row: 0 },
  { col: 0, row: 1 },
  { col: 4, row: 3 },
  { col: 10, row: 11 },
  { col: 25, row: 24 },
  { col: 0, row: 48 },
  { col: 241, row: 97 },
];

describe('heldOutline', () => {
  it.each([
    [
      'of one piece',
      [
        { dx: 0, dy: 0 },
        { dx: 1, dy: 0 },
        { dx: 0, dy: 2 },
      ],
    ],
    [
      'touching itself round a hole',
      [
        { dx: 0, dy: 0 },
        { dx: 1, dy: 0 },
        { dx: 0, dy: 4 },
        { dx: 1, dy: 4 },
        { dx: -1, dy: 2 },
        { dx: 1, dy: 2 },
      ],
    ],
  ])('is the outline round a body %s on every node it is held on', (_, body) => {
    for (const { col, row } of ANCHORS) {
      const cells = body.map(({ dx, dy }) => ({ col: col + dx, row: row + dy }));
      expect(heldOutline(cells)).toEqual(plotOutlines([{ cells }]));
    }
  });
});
