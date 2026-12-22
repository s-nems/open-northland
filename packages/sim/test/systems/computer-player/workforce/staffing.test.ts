import { describe, expect, it } from 'vitest';
import { Settler } from '../../../../src/components/index.js';
import type { PlayerCommand } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { placing } from '../../../fixtures/buildings.js';
import {
  aiSim,
  BUILDER,
  collectModule,
  ctxOf,
  entityOfBuilding,
  HQ_X,
  HQ_Y,
  MILL_TYPE,
  MILLER,
  placeHq,
  placeResources,
  SEAT,
  spawnMen,
  technologyContent,
  VIKING,
} from '../support.js';

/** A seat whose map gave it a mill and one man, a miller, though it has not discovered his trade. */
function givenMiller(): { sim: Simulation; miller: Entity; mill: Entity; run: () => PlayerCommand[] } {
  const content = technologyContent();
  const sim = aiSim(1, content);
  placeHq(sim);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, MILL_TYPE, VIKING),
    x: HQ_X - 8,
    y: HQ_Y + 6,
    owner: SEAT,
    force: true,
  });
  placeResources(sim);
  spawnMen(sim, 1, { jobType: MILLER });
  sim.step();
  const [miller] = sim.world.query(Settler);
  if (miller === undefined) throw new Error('setup: no miller');
  const mill = entityOfBuilding(sim, MILL_TYPE);
  const run = (): PlayerCommand[] => [...collectModule.run(sim.world, { ...ctxOf(sim), content }, SEAT)];
  return { sim, miller, mill, run };
}

const ordersOf = (commands: readonly PlayerCommand[], e: Entity): PlayerCommand[] =>
  commands.filter((c) => 'entity' in c && c.entity === e);

describe('staffing with a trade the seat has not discovered', () => {
  it('posts the craftsman the map gave in his workshop ahead of every other work', () => {
    const { miller, mill, run } = givenMiller();
    expect(ordersOf(run(), miller)).toEqual([
      { kind: 'assignWorker', entity: miller, building: mill, jobPriority: [MILLER] },
    ]);
  });

  it('gives him other work once he left the trade, which no post would take him back into', () => {
    const { sim, miller, mill, run } = givenMiller();
    sim.enqueueSetup({ kind: 'setJob', entity: miller, jobType: BUILDER });
    sim.step();
    expect(sim.world.get(miller, Settler).jobType).toBe(BUILDER);
    const orders = ordersOf(run(), miller);
    expect(orders.filter((c) => c.kind === 'assignWorker' && c.building === mill)).toEqual([]);
  });
});
