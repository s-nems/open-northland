import { describe, expect, it } from 'vitest';
import {
  AiControl,
  Carrying,
  COMPUTER_MODULE_IDS,
  computerModuleEnables,
  Owner,
  Stockpile,
  storeSharedWith,
  Upgrading,
} from '../../../src/components/index.js';
import type { SimEvent } from '../../../src/core/events.js';
import type { Entity } from '../../../src/ecs/world.js';
import { playerCommand, Simulation } from '../../../src/index.js';
import {
  buildingAt,
  grassMap,
  HEADQUARTERS,
  settlerAt,
} from '../economy/production/producer-supply/support.js';
import {
  BAKERY,
  CARRIER,
  OPERATOR,
  utilityContent,
  WAREHOUSE,
  WATER,
} from '../economy/production/utility-content.js';

// A storehouse its owner opened to an ally serves the ally's people as their own would, for as long as
// both hold `friend`.

const LENDER = 0;
const ALLY = 1;
const STRANGER = 2;
const ALLY_BIT = 1 << ALLY;
/** An upper bound on the ticks the baker needs to walk the strip and back with a unit. */
const FETCH_TICKS = 1500;
const STORED_WATER = 5;

function world(): Simulation {
  return new Simulation({ seed: 1, content: utilityContent(), map: grassMap(10, 1) });
}

function owned(sim: Simulation, e: Entity, player: number): Entity {
  sim.world.add(e, Owner, { player });
  return e;
}

function befriend(sim: Simulation, a: number, b: number): void {
  sim.enqueueSetup({ kind: 'setDiplomacy', from: a, to: b, state: 'friend' });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: b, to: a, state: 'friend' });
  sim.step();
}

function share(sim: Simulation, building: Entity, other: number, shared = true): SimEvent[] {
  sim.enqueue(playerCommand(LENDER, { kind: 'setStoreSharing', player: LENDER, building, other, shared }));
  sim.step();
  return sim.events.current().filter((event) => event.kind === 'storeSharingChanged');
}

const waterIn = (sim: Simulation, store: Entity): number =>
  sim.world.get(store, Stockpile).amounts.get(WATER) ?? 0;

/** The lender's storehouse holds water; the ally's baker, posted at an empty bakery, needs it. Returns the
 *  water left in the storehouse after the baker had time to fetch. */
function waterLeftAfter(prepare: (sim: Simulation, storehouse: Entity) => void): number {
  const sim = world();
  const storehouse = owned(sim, buildingAt(sim, WAREHOUSE, 6, 0, [[WATER, STORED_WATER]]), LENDER);
  const bakery = owned(sim, buildingAt(sim, BAKERY, 0, 0), ALLY);
  owned(sim, settlerAt(sim, 0, 0, OPERATOR, bakery), ALLY);
  prepare(sim, storehouse);
  for (let t = 0; t < FETCH_TICKS && waterIn(sim, storehouse) === STORED_WATER; t++) sim.step();
  return waterIn(sim, storehouse);
}

describe('store sharing', () => {
  it("leaves another player's storehouse alone until it is shared", () => {
    expect(waterLeftAfter((sim) => befriend(sim, LENDER, ALLY))).toBe(STORED_WATER);
  });

  it("lets an ally's worker fetch from a shared storehouse", () => {
    const left = waterLeftAfter((sim, storehouse) => {
      befriend(sim, LENDER, ALLY);
      share(sim, storehouse, ALLY);
    });
    expect(left).toBeLessThan(STORED_WATER);
  });

  it("takes an ally's load into a shared storehouse, whose stock it then is", () => {
    const sim = world();
    const storehouse = owned(sim, buildingAt(sim, WAREHOUSE, 6, 0), LENDER);
    befriend(sim, LENDER, ALLY);
    share(sim, storehouse, ALLY);
    const carrier = owned(sim, settlerAt(sim, 0, 0, CARRIER), ALLY);
    sim.world.add(carrier, Carrying, { goodType: WATER, amount: 1 });

    for (let t = 0; t < FETCH_TICKS && waterIn(sim, storehouse) === 0; t++) sim.step();

    expect(waterIn(sim, storehouse)).toBe(1);
  });

  it("takes no load of a computer ally, which plans from its own houses' stock alone", () => {
    const sim = world();
    sim.world.add(sim.world.create(), AiControl, {
      player: ALLY,
      modules: computerModuleEnables(Object.fromEntries(COMPUTER_MODULE_IDS.map((id) => [id, false]))),
      computerEnabled: true,
      mapAiEnabled: false,
      difficulty: 'hard',
    });
    const storehouse = owned(sim, buildingAt(sim, WAREHOUSE, 6, 0), LENDER);
    befriend(sim, LENDER, ALLY);
    share(sim, storehouse, ALLY);
    const carrier = owned(sim, settlerAt(sim, 0, 0, CARRIER), ALLY);
    sim.world.add(carrier, Carrying, { goodType: WATER, amount: 1 });

    sim.run(FETCH_TICKS);

    expect(storeSharedWith(sim.world, storehouse)).toBe(ALLY_BIT);
    expect(waterIn(sim, storehouse)).toBe(0);
  });

  it('opens only a storehouse of the seat, to a player it holds friend with both ways', () => {
    const sim = world();
    const storehouse = owned(sim, buildingAt(sim, WAREHOUSE, 2, 0), LENDER);
    const headquarters = owned(sim, buildingAt(sim, HEADQUARTERS, 6, 0), LENDER);
    const foreign = owned(sim, buildingAt(sim, WAREHOUSE, 8, 0), ALLY);
    sim.enqueueSetup({ kind: 'setDiplomacy', from: LENDER, to: STRANGER, state: 'friend' });
    befriend(sim, LENDER, ALLY);

    expect(share(sim, storehouse, STRANGER)).toEqual([]);
    expect(share(sim, headquarters, ALLY)).toEqual([]);
    expect(share(sim, foreign, STRANGER)).toEqual([]);
    expect(share(sim, storehouse, ALLY)).toEqual([
      { kind: 'storeSharingChanged', entity: storehouse, owner: LENDER, other: ALLY, shared: true },
    ]);
    expect(storeSharedWith(sim.world, storehouse)).toBe(ALLY_BIT);
    expect(storeSharedWith(sim.world, headquarters) | storeSharedWith(sim.world, foreign)).toBe(0);
  });

  it('closes the storehouse when either side stops being a friend, and keeps it closed', () => {
    const sim = world();
    const storehouse = owned(sim, buildingAt(sim, WAREHOUSE, 2, 0), LENDER);
    befriend(sim, LENDER, ALLY);
    share(sim, storehouse, ALLY);

    sim.enqueueSetup({ kind: 'setDiplomacy', from: ALLY, to: LENDER, state: 'neutral' });
    sim.step();
    const closed = sim.events.current().filter((event) => event.kind === 'storeSharingChanged');
    expect(closed).toEqual([
      { kind: 'storeSharingChanged', entity: storehouse, owner: LENDER, other: ALLY, shared: false },
    ]);

    befriend(sim, LENDER, ALLY);
    expect(storeSharedWith(sim.world, storehouse)).toBe(0);
  });

  it('closes the storehouse when its upgrade begins, and opens none being upgraded', () => {
    const sim = world();
    const storehouse = owned(sim, buildingAt(sim, WAREHOUSE, 2, 0), LENDER);
    befriend(sim, LENDER, ALLY);
    share(sim, storehouse, ALLY);

    sim.world.add(storehouse, Upgrading, { target: WAREHOUSE, savedStock: new Map(), seeded: new Map() });
    sim.step();
    expect(storeSharedWith(sim.world, storehouse)).toBe(0);

    expect(share(sim, storehouse, ALLY)).toEqual([]);
  });
});
