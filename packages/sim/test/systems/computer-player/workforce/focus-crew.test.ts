import { describe, expect, it } from 'vitest';
import { focusPriorityOrders } from '../../../../src/systems/computer-player/workforce/focus-crew.js';
import { placing } from '../../../fixtures/buildings.js';
import { aiSim, entityOfBuilding, HQ_Y, MILL_TYPE, placeHq, SEAT, VIKING } from '../support.js';

function millSite() {
  const sim = aiSim();
  placeHq(sim);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, MILL_TYPE, VIKING),
    x: 4,
    y: HQ_Y + 8,
    owner: SEAT,
    underConstruction: true,
  });
  sim.step();
  return { sim, mill: entityOfBuilding(sim, MILL_TYPE) };
}

describe('focusPriorityOrders', () => {
  it('marks the focus site once, and lifts the mark while the builders are to spread', () => {
    const { sim, mill } = millSite();
    const mark = focusPriorityOrders(sim.world, mill, false);
    expect(mark).toEqual([{ kind: 'setConstructionPriority', building: mill, prioritized: true }]);
    expect(focusPriorityOrders(sim.world, mill, true)).toEqual([]);

    for (const c of mark) sim.enqueueSetup(c);
    sim.step();
    expect(focusPriorityOrders(sim.world, mill, false)).toEqual([]);
    expect(focusPriorityOrders(sim.world, mill, true)).toEqual([
      { kind: 'setConstructionPriority', building: mill, prioritized: false },
    ]);
  });
});
