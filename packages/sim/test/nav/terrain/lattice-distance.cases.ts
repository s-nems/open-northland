import { describe, expect, it } from 'vitest';
import { buildTerrainGraph, nodeLatticeDistance } from '../../../src/index.js';
import { testContent } from '../../fixtures/content.js';
import { stepDijkstra } from '../../fixtures/step-dijkstra.js';
import { rawGrid } from './support.js';

/** An open grid wide enough that a walk from its middle to any node in the checked box never touches
 *  the border, and the two middle rows it is walked from. */
const OPEN_SIDE = 41;
const MIDDLE = OPEN_SIDE >> 1;
const CHECK_REACH = 12;

describe('nodeLatticeDistance', () => {
  it('equals the cheapest walk over the graph steps from an even and from an odd row', () => {
    const g = buildTerrainGraph(testContent(), rawGrid(OPEN_SIDE, OPEN_SIDE));
    for (const fromY of [MIDDLE, MIDDLE + 1]) {
      const from = g.nodeAt(MIDDLE, fromY);
      const walked = stepDijkstra(g, from);
      for (let y = fromY - CHECK_REACH; y <= fromY + CHECK_REACH; y++) {
        for (let x = MIDDLE - CHECK_REACH; x <= MIDDLE + CHECK_REACH; x++) {
          const to = g.nodeAt(x, y);
          expect(nodeLatticeDistance(g, from, to), `(${MIDDLE},${fromY}) -> (${x},${y})`).toBe(
            walked.get(to),
          );
          expect(nodeLatticeDistance(g, to, from)).toBe(walked.get(to));
        }
      }
    }
  });
});
