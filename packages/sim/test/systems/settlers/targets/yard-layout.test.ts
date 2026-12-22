import { describe, expect, it } from 'vitest';
import { Position, Stockpile, setStockAmount } from '../../../../src/components/index.js';
import { positionOfNode, Simulation } from '../../../../src/index.js';
import { collectTargets, nearestFreeYardNode } from '../../../../src/systems/settlers/targets/index.js';
import { testContent } from '../../../fixtures/content.js';
import {
  bindToFlag,
  ctxOf,
  grassMap,
  makeWoodcutter,
  WIDE_RADIUS,
  WOOD,
} from '../drives/gatherer-flag/support.js';

function fixture(row = 10) {
  const sim = new Simulation({ seed: 23, content: testContent(), map: grassMap(30, 30) });
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('missing yard terrain');
  const worker = makeWoodcutter(sim, 3, 3);
  const flag = bindToFlag(sim, worker, 0, 0, WIDE_RADIUS);
  sim.world.add(flag, Position, positionOfNode(10, row));
  const here = terrain.nodeAt(6, 6);
  const pick = (after?: ReturnType<typeof terrain.nodeAt>) =>
    nearestFreeYardNode(
      collectTargets(sim.world, ctxOf(sim), terrain).yard,
      sim.world,
      terrain,
      flag,
      WOOD,
      here,
      after,
    );
  const heap = (hx: number, hy: number, fill = 5, good = WOOD) => {
    const e = sim.world.create();
    sim.world.add(e, Position, positionOfNode(hx, hy));
    sim.world.add(e, Stockpile, { amounts: new Map([[good, fill]]) });
    return e;
  };
  return { sim, terrain, worker, flag, pick, heap };
}

describe('flag yard layout', () => {
  it('tops up the centre and reuses a drained inner heap before expanding', () => {
    const { sim, terrain, pick, heap } = fixture();
    const centre = heap(10, 10, 4);
    expect(pick()).toBe(terrain.nodeAt(10, 10));
    setStockAmount(sim.world, centre, WOOD, 5);
    const east = heap(11, 10);
    expect(pick()).toBe(terrain.nodeAt(10, 11));
    setStockAmount(sim.world, east, WOOD, 0);
    expect(pick()).toBe(terrain.nodeAt(11, 10));
  });
});
