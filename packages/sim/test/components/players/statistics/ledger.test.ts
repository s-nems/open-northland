import { describe, expect, it } from 'vitest';
import { Carrying, Owner, playerLedger, wornSlot } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation } from '../../../../src/index.js';
import { MEAL_UNITS, takeMealUnit } from '../../../../src/systems/settlers/atomics/effects/goods/consume.js';
import {
  equipFromStore,
  unequipWornGood,
} from '../../../../src/systems/settlers/atomics/effects/goods/equip.js';
import {
  pickupFromStore,
  pileupIntoStore,
} from '../../../../src/systems/settlers/atomics/effects/goods/transfer.js';
import {
  buildingAt,
  ctxOf,
  grassMap,
  settlerAt,
} from '../../../systems/economy/production/producer-supply/support.js';
import {
  CARRIER,
  utilityContent,
  WAREHOUSE,
  WATER,
} from '../../../systems/economy/production/utility-content.js';

const PLAYER = 3;
const ALLY = 4;
const MAP_WIDTH = 16;
const STOCKED_WATER = 4;
const CARRIED_WATER = 2;
/** The fixture's boots good. */
const SHOES = 8;
const BOOTS_SLOT = 0;

function owned(sim: Simulation, e: Entity, player = PLAYER): Entity {
  sim.world.add(e, Owner, { player });
  return e;
}

describe('player ledger', () => {
  it("counts a meal consumed for its eater's owner and a carry between stores as no flow", () => {
    const sim = new Simulation({ seed: 1, content: utilityContent(), map: grassMap(MAP_WIDTH, 1) });
    const from = owned(sim, buildingAt(sim, WAREHOUSE, 2, 0, [[WATER, STOCKED_WATER]]));
    const to = owned(sim, buildingAt(sim, WAREHOUSE, 6, 0));
    const settler = owned(sim, settlerAt(sim, 2, 0, CARRIER));

    pickupFromStore(sim.world, ctxOf(sim), settler, from, WATER, CARRIED_WATER);
    pileupIntoStore(sim.world, ctxOf(sim), settler, to);
    expect(takeMealUnit(sim.world, ctxOf(sim), settler, from, WATER)).toBe(true);

    expect(playerLedger(sim.world, PLAYER).goodsConsumed).toEqual(new Map([[WATER, MEAL_UNITS]]));
  });

  it("counts what another player's settler takes out of a store or puts into it as shared by both", () => {
    const sim = new Simulation({ seed: 1, content: utilityContent(), map: grassMap(MAP_WIDTH, 1) });
    const stock: [number, number][] = [
      [WATER, STOCKED_WATER],
      [SHOES, 1],
    ];
    const store = owned(sim, buildingAt(sim, WAREHOUSE, 2, 0, stock));
    const guest = owned(sim, settlerAt(sim, 2, 0, CARRIER), ALLY);

    // Two units fetched and one of them brought back, a meal, and a pair of shoes put on.
    pickupFromStore(sim.world, ctxOf(sim), guest, store, WATER, CARRIED_WATER);
    sim.world.mut(guest, Carrying).amount = 1;
    pileupIntoStore(sim.world, ctxOf(sim), guest, store);
    expect(takeMealUnit(sim.world, ctxOf(sim), guest, store, WATER)).toBe(true);
    equipFromStore(sim.world, ctxOf(sim), guest, store, SHOES, 'boots', BOOTS_SLOT);

    const taken = new Map([
      [WATER, CARRIED_WATER + MEAL_UNITS],
      [SHOES, 1],
    ]);
    const returned = new Map([[WATER, 1]]);
    expect(playerLedger(sim.world, PLAYER).goodsSharedOut).toEqual(taken);
    expect(playerLedger(sim.world, ALLY).goodsSharedIn).toEqual(taken);
    expect(playerLedger(sim.world, ALLY).goodsSharedOut).toEqual(returned);
    expect(playerLedger(sim.world, PLAYER).goodsSharedIn).toEqual(returned);
  });

  it('counts no gear consumed while a unit is worn or taken off unused', () => {
    const sim = new Simulation({ seed: 1, content: utilityContent(), map: grassMap(MAP_WIDTH, 1) });
    const store = owned(sim, buildingAt(sim, WAREHOUSE, 2, 0, [[SHOES, 1]]));
    const settler = owned(sim, settlerAt(sim, 2, 0, CARRIER));

    equipFromStore(sim.world, ctxOf(sim), settler, store, SHOES, 'boots', BOOTS_SLOT);
    expect(wornSlot(sim.world, settler, 'boots', BOOTS_SLOT)?.goodType).toBe(SHOES);
    unequipWornGood(sim.world, ctxOf(sim), settler, 'boots', BOOTS_SLOT, null);

    expect(sim.world.get(settler, Carrying).goodType).toBe(SHOES);
    expect(playerLedger(sim.world, PLAYER).goodsConsumed.size).toBe(0);
  });
});
