import { describe, expect, it } from 'vitest';
import type { Simulation } from '../../../../../src/index.js';
import type { BuildOrderEntry } from '../../../../../src/systems/computer-player/build-order/order/entries.js';
import { entryStatuses } from '../../../../../src/systems/computer-player/build-order/steps/status.js';
import { placing } from '../../../../fixtures/buildings.js';
import {
  aiSim,
  BAKERY_TOP_TYPE,
  BAKERY_TYPE,
  ctxOf,
  entityOfBuilding,
  HQ_TYPE,
  HQ_X,
  HQ_Y,
  IRON,
  makeAiSeat,
  placeResources,
  RESOURCE_SPOTS,
  SEAT,
  VIKING,
} from '../../support.js';

function seat(ironStock = 0, ironOnMap = true): Simulation {
  const sim = aiSim();
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: SEAT, tribes: [VIKING] });
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HQ_TYPE, VIKING),
    x: HQ_X,
    y: HQ_Y,
    owner: SEAT,
    initialGoods: [{ good: IRON, amount: ironStock }],
  });
  if (ironOnMap) placeResources(sim, [RESOURCE_SPOTS.iron]);
  makeAiSeat(sim, SEAT, { houseBuild: false });
  sim.step();
  return sim;
}

describe('build order progress', () => {
  it("counts a building rising to a placement step's tier, so no copy goes up beside the upgrade", () => {
    const entry: BuildOrderEntry = { kind: 'place', building: 'work_bakery_01', count: 1 };
    const sim = seat();
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, BAKERY_TYPE, VIKING),
      x: HQ_X + 8,
      y: HQ_Y,
      owner: SEAT,
    });
    sim.step();
    expect(entryStatuses(sim.world, ctxOf(sim), SEAT, [entry])).toEqual(['unmet']);
    const bakery = entityOfBuilding(sim, BAKERY_TYPE);
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: bakery, target: BAKERY_TOP_TYPE });
    sim.step();
    expect(entryStatuses(sim.world, ctxOf(sim), SEAT, [entry])).toEqual(['satisfied']);
  });

  it('passes a collector over while its good lies stocked, hiring again under half of it', () => {
    const STOCKED = 10;
    const gatherer: BuildOrderEntry = { kind: 'collector', good: 'iron', stockedAt: STOCKED };
    const status = (stock: number) => {
      const sim = seat(stock);
      return entryStatuses(sim.world, ctxOf(sim), SEAT, [gatherer])[0];
    };
    expect(status(STOCKED)).toBe('skip');
    expect(status(STOCKED / 2)).toBe('skip');
    expect(status(STOCKED / 2 - 1)).toBe('unmet');
  });
});
