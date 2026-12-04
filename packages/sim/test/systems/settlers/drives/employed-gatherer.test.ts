import { describe, expect, it } from 'vitest';
import {
  Building,
  Felling,
  JobAssignment,
  Owner,
  Position,
  ProductionCounters,
  productionCountOf,
  Resource,
  Stockpile,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { fx, Simulation } from '../../../../src/index.js';
import {
  anchorOnlyFootprint,
  stampResourceFootprintData,
  stockCapacity,
} from '../../../../src/systems/index.js';
import { setGatherGood, setJob, setProductionCount } from '../../../../src/systems/orders/index.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { gatherPick } from '../../../fixtures/production-counters.js';
import { settlerAt } from '../../../fixtures/settler.js';
import { grassNodeMap as grassMap } from '../../../fixtures/terrain.js';

/**
 * THE EMPLOYED GATHERER'S STORE FILTER (user rule 2026-07-16): a flag-less gatherer bound to a stocking
 * building forages ONLY for goods that building's stockpile stores - a smithy's collector fetches its
 * iron/wood, never the quarry's stone - narrowed further by its {@link ProductionCounters}, which the
 * `setGatherGood` command sets to one good (`null` resets to every stored good). The fixture collector
 * (job 7) may harvest wood AND stone; the sawmill stores wood only, so stone is what the filter must exclude.
 */

const WOOD = 1;
const STONE = 4;
const COLLECTOR = 7;
const WOODCUTTER = 1;
const VIKING = 1;
const HUMAN = 0;
const SAWMILL = 2; // fixture building type storing wood + plank (no stone)
const WAREHOUSE = 7; // fixture storage stocking every good (wood AND stone)
const HEADQUARTERS = 1; // fixture larder: a food_simple slot, no raw meat slot
const HUNTER = 15;
const MEAT = 21;
const WOOD_HARVEST = 24;
const STONE_HARVEST = 25;

function placeBuilding(sim: Simulation, buildingType: number, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, {
    ...standingHouse(sim.content, buildingType, VIKING),
    built: fx.fromInt(1),
    level: 0,
  });
  sim.world.add(e, Stockpile, { amounts: new Map() });
  return e;
}

/** An OWNED collector employed at `workplace` (JobAssignment stamped directly - the planner only
 *  reads the binding, not how it was made). */
function employedCollector(sim: Simulation, x: number, y: number, workplace: Entity): Entity {
  const e = settlerAt(sim, { jobType: COLLECTOR, position: { x: fx.fromInt(x), y: fx.fromInt(y) } });
  sim.world.add(e, Owner, { player: HUMAN });
  sim.world.add(e, JobAssignment, { workplace });
  return e;
}

function placeTree(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Resource, { goodType: WOOD, remaining: 4, harvestAtomic: WOOD_HARVEST });
  stampResourceFootprintData(sim.world, e, anchorOnlyFootprint());
  sim.world.add(e, Felling, { chops: 0 });
  return e;
}

function placeStone(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Resource, { goodType: STONE, remaining: 5, harvestAtomic: STONE_HARVEST });
  stampResourceFootprintData(sim.world, e, anchorOnlyFootprint());
  return e;
}

function sceneSim(): Simulation {
  return new Simulation({ seed: 1, content: testContent(), map: grassMap(40, 8) });
}

describe('employed gatherer - the workplace store filter', () => {
  it('forages only workplace-stored goods: skips a NEARER stone for the sawmill wood', () => {
    const sim = sceneSim();
    const mill = placeBuilding(sim, SAWMILL, 1, 1);
    const worker = employedCollector(sim, 8, 1, mill);
    const stone = placeStone(sim, 9, 1); // right beside the collector
    const tree = placeTree(sim, 14, 1); // farther away, but the only good the sawmill stores
    sim.run(200); // plenty to walk over and start felling
    expect(sim.world.get(stone, Resource).remaining).toBe(5); // untouched - not a sawmill ware
    // The wood was worked instead: the tree is being chopped (or already fell and was reaped).
    const chopped = !sim.world.isAlive(tree) || sim.world.get(tree, Felling).chops > 0;
    expect(chopped).toBe(true);
    expect(sim.world.has(worker, ProductionCounters)).toBe(false); // no pick made - filter alone did this
  });

  it('an unemployed roamer keeps the old behaviour: takes the nearest node regardless of good', () => {
    const sim = sceneSim();
    const worker = settlerAt(sim, { jobType: COLLECTOR, position: { x: fx.fromInt(8), y: fx.fromInt(1) } });
    sim.world.add(worker, Owner, { player: HUMAN });
    const stone = placeStone(sim, 9, 1);
    placeTree(sim, 14, 1);
    sim.run(120);
    // The nearer stone is mined - possibly to depletion (a drained deposit entity is reaped entirely).
    const left = sim.world.isAlive(stone) ? sim.world.get(stone, Resource).remaining : 0;
    expect(left).toBeLessThan(5);
  });

  it('setGatherGood pins an employed gatherer to ONE stored good and null resets it', () => {
    const sim = sceneSim();
    const store = placeBuilding(sim, WAREHOUSE, 1, 1); // stocks wood AND stone
    const worker = employedCollector(sim, 8, 1, store);
    setGatherGood(sim.world, ctxOf(sim), { kind: 'setGatherGood', entity: worker, goodType: WOOD });
    expect(gatherPick(sim, worker)).toBe(WOOD);
    const stone = placeStone(sim, 9, 1);
    sim.run(120);
    expect(sim.world.get(stone, Resource).remaining).toBe(5); // pinned to wood - the stone is not its pick
    setGatherGood(sim.world, ctxOf(sim), { kind: 'setGatherGood', entity: worker, goodType: null });
    expect(sim.world.has(worker, ProductionCounters)).toBe(false);
  });

  // The pin accepts a good the workplace stores in its BANKED form, matching the forage filter above and
  // `pileupIntoStore`: the HQ shelves a hunter's meat as food, so "stored" cannot mean the raw slot alone
  // or the settlement's hunter could not be pinned to his own product.
  it('setGatherGood accepts a dish the workplace stores only as its edible', () => {
    const sim = sceneSim();
    const hq = placeBuilding(sim, HEADQUARTERS, 1, 1); // a food slot, no meat slot
    const hunter = settlerAt(sim, { jobType: HUNTER, position: { x: fx.fromInt(4), y: fx.fromInt(1) } });
    sim.world.add(hunter, Owner, { player: HUMAN });
    sim.world.add(hunter, JobAssignment, { workplace: hq });

    setGatherGood(sim.world, ctxOf(sim), { kind: 'setGatherGood', entity: hunter, goodType: MEAT });

    expect(gatherPick(sim, hunter)).toBe(MEAT);
  });

  // The gate reads the building TYPE's slots, not a live store's capacity: employment has no built gate,
  // so a collector can report in while its warehouse is still a foundation. Judged on capacity, the order
  // would measure the construction bill and silently drop a pick the Work menu still offers.
  it('accepts a pick at a workplace that is still a construction site', () => {
    const sim = sceneSim();
    const site = placeBuilding(sim, WAREHOUSE, 1, 1);
    sim.world.mut(site, Building).built = fx.fromInt(0);
    const worker = employedCollector(sim, 8, 1, site);
    // The premise: a site advertises only its outstanding materials, and this fixture warehouse bills
    // none - so a capacity-based gate refuses wood here and the test would pass vacuously without it.
    expect(stockCapacity(sim.world, ctxOf(sim), site, WOOD)).toBe(0);

    setGatherGood(sim.world, ctxOf(sim), { kind: 'setGatherGood', entity: worker, goodType: WOOD });

    expect(gatherPick(sim, worker)).toBe(WOOD);
  });

  it('rejects a good the workplace does not store (recoverable bad input)', () => {
    const sim = sceneSim();
    const mill = placeBuilding(sim, SAWMILL, 1, 1);
    const worker = employedCollector(sim, 8, 1, mill);
    setGatherGood(sim.world, ctxOf(sim), { kind: 'setGatherGood', entity: worker, goodType: STONE });
    expect(sim.world.has(worker, ProductionCounters)).toBe(false);
  });

  it('an employment change clears the pick (the selection was made under the old workplace)', () => {
    const sim = sceneSim();
    const store = placeBuilding(sim, WAREHOUSE, 1, 1);
    const worker = employedCollector(sim, 8, 1, store);
    setGatherGood(sim.world, ctxOf(sim), { kind: 'setGatherGood', entity: worker, goodType: WOOD });
    expect(sim.world.has(worker, ProductionCounters)).toBe(true);
    setJob(sim.world, ctxOf(sim), { kind: 'setJob', entity: worker, jobType: WOODCUTTER });
    expect(sim.world.has(worker, ProductionCounters)).toBe(false);
  });

  it('carries off the whole felled trunk even once the fell spent its last counted unit', () => {
    const sim = sceneSim();
    const mill = placeBuilding(sim, SAWMILL, 1, 1);
    const worker = employedCollector(sim, 8, 1, mill);
    setProductionCount(sim.world, ctxOf(sim), {
      kind: 'setProductionCount',
      entity: worker,
      goodType: WOOD,
      count: 1,
    });
    const tree = placeTree(sim, 14, 1);
    const yieldUnits = sim.world.get(tree, Resource).remaining;
    sim.run(3000);
    expect(productionCountOf(sim.world.get(worker, ProductionCounters), WOOD)).toBe(0);
    expect(sim.world.get(mill, Stockpile).amounts.get(WOOD) ?? 0).toBe(yieldUnits);
  });

  it('obeys its counters on top of the store filter: a stopped stored good is left standing', () => {
    const sim = sceneSim();
    const store = placeBuilding(sim, WAREHOUSE, 1, 1); // stocks wood AND stone
    const worker = employedCollector(sim, 8, 1, store);
    setProductionCount(sim.world, ctxOf(sim), {
      kind: 'setProductionCount',
      entity: worker,
      goodType: STONE,
      count: 0,
    });
    const stone = placeStone(sim, 9, 1); // right beside the collector
    const tree = placeTree(sim, 14, 1);
    sim.run(200);
    expect(sim.world.get(stone, Resource).remaining).toBe(5);
    const chopped = !sim.world.isAlive(tree) || sim.world.get(tree, Felling).chops > 0;
    expect(chopped).toBe(true);
  });
});
