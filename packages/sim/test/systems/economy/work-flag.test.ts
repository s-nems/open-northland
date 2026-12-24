import { beforeEach, describe, expect, it } from 'vitest';
import { DeliveryFlag, Position, WorkFlag } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { nodeOfPosition, positionOfNode, Simulation } from '../../../src/index.js';
import type { TerrainGraph } from '../../../src/nav/terrain/index.js';
import { evictWorkFlagsFromCells } from '../../../src/systems/economy/work-flag.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { settlerOn } from '../../fixtures/river-bank.js';
import { waterColumnMap } from '../../fixtures/terrain.js';

const WOODCUTTER = 1;
const CARPENTER = 2;
/** A river one cell wide with no ford: its column is nodes 20 to 22, the near bank starts east of it. */
const RIVER_CELL = 10;
const BANK = { hx: 23, hy: 12 };
/** How far round {@link BANK} its own shore is taken, so the far shore holds the nearest free node. */
const CROWDED_NODES = 4;

describe('a work flag stays on its own shore', () => {
  let sim: Simulation;
  let terrain: TerrainGraph;
  let near: number;
  /** The flag on {@link BANK}. */
  let flag: Entity;

  beforeEach(() => {
    sim = new Simulation({ seed: 5, content: testContent(), map: waterColumnMap(24, 12, RIVER_CELL) });
    if (sim.terrain === undefined) throw new Error('mapped sim');
    terrain = sim.terrain;
    near = terrain.componentOf(terrain.nodeAt(BANK.hx, BANK.hy));
    for (let dy = -CROWDED_NODES; dy <= CROWDED_NODES; dy++) {
      const reach = CROWDED_NODES - Math.abs(dy);
      for (let dx = -reach; dx <= reach; dx++) {
        const node = terrain.nodeAt(BANK.hx + dx, BANK.hy + dy);
        if (terrain.componentOf(node) !== near) continue;
        const e = flagAt(BANK.hx + dx, BANK.hy + dy);
        if (dx === 0 && dy === 0) flag = e;
      }
    }
  });

  function flagAt(hx: number, hy: number): Entity {
    const e = sim.world.create();
    sim.world.add(e, Position, positionOfNode(hx, hy));
    sim.world.add(e, DeliveryFlag, {});
    return e;
  }

  function shoreOf(e: Entity): number {
    const p = sim.world.get(e, Position);
    const at = nodeOfPosition(p.x, p.y);
    return terrain.componentOf(terrain.nodeAt(at.hx, at.hy));
  }

  it('when the ground under it closes', () => {
    const closed = new Set([terrain.nodeAt(BANK.hx, BANK.hy)]);
    evictWorkFlagsFromCells(sim.world, ctxOf(sim), terrain, closed);
    expect(sim.world.get(flag, Position)).not.toEqual(positionOfNode(BANK.hx, BANK.hy));
    expect(shoreOf(flag)).toBe(near);
  });

  it('when a new gatherer plants it at his feet', () => {
    const settler = settlerOn(sim, { x: 11, y: 6 }, CARPENTER);
    sim.world.add(settler, Position, positionOfNode(BANK.hx, BANK.hy));
    sim.enqueueSetup({ kind: 'setJob', entity: settler, jobType: WOODCUTTER });
    sim.step();
    expect(shoreOf(sim.world.get(settler, WorkFlag).flag)).toBe(near);
  });

  it.each([
    ['taken ground', BANK.hx],
    ['the water', BANK.hx - 2],
  ])('when the player clicks %s', (_where, hx) => {
    const settler = settlerOn(sim, { x: 18, y: 6 }, WOODCUTTER);
    sim.enqueueSetup({ kind: 'setWorkFlag', entity: settler, x: hx, y: BANK.hy });
    sim.step();
    expect(shoreOf(sim.world.get(settler, WorkFlag).flag)).toBe(near);
  });
});
