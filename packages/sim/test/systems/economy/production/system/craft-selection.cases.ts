import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  JobAssignment,
  Owner,
  Position,
  PRODUCTION_UNLIMITED,
  Production,
  ProductionCounters,
  productionCountOf,
  SettlerProgress,
  Stockpile,
} from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import { fx, ONE, Simulation } from '../../../../../src/index.js';
import { bindEmployment } from '../../../../../src/systems/economy/jobs/index.js';
import { productionSystem } from '../../../../../src/systems/index.js';
import {
  assignWorker,
  setJob,
  setProductionCount,
  setProductionGoods,
} from '../../../../../src/systems/orders/index.js';
import { standingHouse } from '../../../../fixtures/buildings.js';
import { testContent } from '../../../../fixtures/content.js';
import { nextTickCtxOf } from '../../../../fixtures/context.js';
import {
  CARPENTER,
  CYCLE_TICKS,
  ctxOf,
  PLANK_GATE_EARNED,
  PLANK_GATE_RAW_XP,
  spawnSettler,
  WOOD,
  WOOD_TRACK,
  WOODCUTTER,
} from './support.js';

// The fixture forge (typeId 9): one carpenter operator, TWO per-product recipes off the same wood
// input - wood → plank (2) and wood → food_simple (3), in that content order.
const FORGE = 9;
const PLANK = 2;
const FOOD = 3;
/** A good typeId the forge has no recipe for - the invalid/orphaned-pick cases. */
const UNMADE = 99;

function forge(sim: Simulation, wood: number): { forge: Entity; smith: Entity } {
  spawnSettler(sim, WOODCUTTER, 9, 9); // the tech enabler - plank is gated on a woodcutter existing
  const building = sim.world.create();
  sim.world.add(building, Building, { ...standingHouse(sim.content, FORGE, 1), built: ONE, level: 0 });
  sim.world.add(building, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
  sim.world.add(building, Stockpile, { amounts: new Map([[WOOD, wood]]) });
  // Spawned with the fixture's `needforgood PLANK` row earned, like the sawmill's worker - the
  // needforgood rotation gate has its own case below (which clears the XP again).
  const smith = spawnSettler(sim, CARPENTER, 0, 0, PLANK_GATE_EARNED);
  // An orderable, bound operator: setProductionGoods requires an OWNED settler with a workplace binding.
  sim.world.add(smith, Owner, { player: 0 });
  sim.world.add(smith, JobAssignment, { workplace: building });
  return { forge: building, smith };
}

/** Run the system until `count` cycles have completed (each takes CYCLE_TICKS + the start tick). */
function runCycles(sim: Simulation, count: number): void {
  for (let t = 0; t < (CYCLE_TICKS + 1) * count + 1; t++) productionSystem(sim.world, nextTickCtxOf(sim));
}

describe('productionSystem - per-product recipes and the craft selection', () => {
  it('a worker with no selection rotates through every product (1 plank, 1 food, 1 plank…)', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f } = forge(sim, 4);
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(WOOD)).toBe(0);
    // Planks read the slow plank track (no bonus yet); the two food batches read the general track at
    // 29% and 45%, banking 4 + 6 tenths: one whole bonus food on top of the two base ones.
    expect(stock.get(PLANK)).toBe(2);
    expect(stock.get(FOOD)).toBe(3);
  });

  it('each in-flight cycle carries the product it crafts', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f } = forge(sim, 2);
    productionSystem(sim.world, nextTickCtxOf(sim)); // starts the first cycle
    expect(sim.world.get(f, Production).cycles[0]?.goodType).toBe(PLANK); // first product in content order
  });

  it('setProductionGoods pins the worker to the chosen product only', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [FOOD] });
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    // 4 base + 1 whole experience-bonus unit: the smith's four batches bank 2 + 4 + 5 + 6 tenths of
    // extra output (17/29/38/45%), crossing a whole unit on the third.
    expect(stock.get(FOOD)).toBe(5);
    expect(stock.get(PLANK) ?? 0).toBe(0);
  });

  it('a multi-good selection alternates between exactly the chosen products', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    setProductionGoods(sim.world, ctxOf(sim), {
      kind: 'setProductionGoods',
      entity: smith,
      goods: [FOOD, PLANK],
    });
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(PLANK)).toBe(2);
    expect(stock.get(FOOD)).toBe(3); // two base plus the general track's banked bonus, as above
  });

  it('an empty selection removes the component, making every product unlimited', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 4);
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [FOOD] });
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[PLANK, 0]]);
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [] });
    expect(sim.world.has(smith, ProductionCounters)).toBe(false);
  });

  it('drops goods the workplace does not make; a selection with none left is ignored', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 4);
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [UNMADE] });
    expect(sim.world.has(smith, ProductionCounters)).toBe(false); // recoverable bad input - no-op
    setProductionGoods(sim.world, ctxOf(sim), {
      kind: 'setProductionGoods',
      entity: smith,
      goods: [UNMADE, FOOD],
    });
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[PLANK, 0]]); // invalid entry dropped
  });

  it('an employment change clears the pick (setJob routes through reidleAsJob)', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 4);
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [FOOD] });
    expect(sim.world.has(smith, ProductionCounters)).toBe(true);
    setJob(sim.world, ctxOf(sim), { kind: 'setJob', entity: smith, jobType: WOODCUTTER });
    expect(sim.world.has(smith, ProductionCounters)).toBe(false);
  });

  it('an orphaned counter (a good this workplace does not make) leaves its own products unlimited', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    // Stamp a counter for a good the forge has no recipe for - the state a content rebase could leave.
    sim.world.add(smith, ProductionCounters, { counters: [[UNMADE, 0]], cursor: 0 });
    runCycles(sim, 2);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect((stock.get(PLANK) ?? 0) + (stock.get(FOOD) ?? 0)).toBeGreaterThan(0); // still producing
  });

  it('the needforgood threshold locks a product until the operator earns its repeats', () => {
    // The fixture's own `needforgood PLANK` row (30 wood-track repeats): a FRESH smith may not forge
    // planks yet, so every batch goes to the ungated food (4 + 1 experience-bonus unit); the seeded
    // veteran path is every other case in this file.
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    sim.world.mut(smith, SettlerProgress).experience.delete(WOOD_TRACK); // back to unearned
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(PLANK) ?? 0).toBe(0); // locked - the rotation skips it
    expect(stock.get(FOOD)).toBe(5); // the ungated ware keeps flowing
  });

  it('a pick naming only unearned goods degrades to the earned products, not a stall', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    sim.world.mut(smith, SettlerProgress).experience.delete(WOOD_TRACK); // plank unearned again
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [PLANK] });
    runCycles(sim, 2);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(PLANK) ?? 0).toBe(0); // still locked
    expect(stock.get(FOOD) ?? 0).toBeGreaterThan(0); // kept crafting what it HAS earned
  });

  it('a blocked product is skipped, not a deadlock: the rotation crafts what it can', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    // Pin the rotation to start at FOOD, then fill the food slot so only plank can start.
    setProductionGoods(sim.world, ctxOf(sim), {
      kind: 'setProductionGoods',
      entity: smith,
      goods: [FOOD, PLANK],
    });
    sim.world.mut(f, Stockpile).amounts.set(FOOD, 20); // food slot at capacity - food can't start
    runCycles(sim, 2);
    expect(sim.world.get(f, Stockpile).amounts.get(PLANK)).toBe(2); // plank kept flowing
  });

  it('skips a product whose input stock is entirely absent', () => {
    const content = testContent();
    const secondRecipe = content.buildings.find((building) => building.typeId === FORGE)?.recipes[1];
    if (secondRecipe === undefined) throw new Error('fixture forge needs its second recipe');
    secondRecipe.inputs = [{ goodType: 6, amount: 1 }];
    const sim = new Simulation({ seed: 1, content });
    const { forge: f, smith } = forge(sim, 1);
    sim.world.add(smith, ProductionCounters, { counters: [], cursor: 1 });

    productionSystem(sim.world, nextTickCtxOf(sim));

    expect(sim.world.get(f, Production).cycles[0]?.goodType).toBe(PLANK);
  });
});

describe('a fresh hire - starts on the first product', () => {
  /** The fixture forge with its smith posted through the real binding instead of a bare component. */
  function hiredForge(sim: Simulation, wood: number): { forge: Entity; smith: Entity } {
    const hired = forge(sim, wood);
    sim.world.remove(hired.smith, JobAssignment);
    bindEmployment(sim.world, ctxOf(sim), hired.smith, hired.forge);
    return hired;
  }

  it('makes only the workplace’s first product, every other one stopped', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = hiredForge(sim, 4);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[FOOD, 0]]);
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(PLANK)).toBe(4);
    expect(stock.get(FOOD) ?? 0).toBe(0);
  });

  it('keeps a product earned after the hire stopped', () => {
    // The fixture's experience gate moved from the plank to the food, so the smith starts able to make
    // only its first product and earns the second one while it works.
    const content = testContent();
    for (const tribe of content.tribes) {
      for (const row of tribe.jobRequirements)
        if (row.target === 'good' && row.targetId === PLANK) row.targetId = FOOD;
    }
    const sim = new Simulation({ seed: 1, content });
    const { forge: f, smith } = forge(sim, 4);
    sim.world.mut(smith, SettlerProgress).experience.delete(WOOD_TRACK); // the food still locked
    sim.world.remove(smith, JobAssignment);
    bindEmployment(sim.world, ctxOf(sim), smith, f);
    sim.world.mut(smith, SettlerProgress).experience.set(WOOD_TRACK, PLANK_GATE_RAW_XP); // now earned
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(PLANK)).toBe(4);
    expect(stock.get(FOOD) ?? 0).toBe(0);
    expect(productionCountOf(sim.world.get(smith, ProductionCounters), FOOD)).toBe(0);
  });
});

describe('a move between workplaces - keeps the pick along one upgrade chain', () => {
  /** A forge copy the fixture adds: the chain tier above the forge, making only `products`. */
  const FORGE_TIER = 90;
  /** A forge copy outside the forge's chain. */
  const OTHER_FORGE = 91;

  function chainedContent(tierProducts: readonly number[]): ContentSet {
    const content = testContent();
    const base = content.buildings.find((b) => b.typeId === FORGE);
    if (base === undefined) throw new Error('fixture has no forge');
    const tier = structuredClone(base);
    tier.typeId = FORGE_TIER;
    tier.recipes = tier.recipes.filter((r) => r.outputs.some((o) => tierProducts.includes(o.goodType)));
    const other = structuredClone(base);
    other.typeId = OTHER_FORGE;
    base.upgradeTarget = FORGE_TIER;
    content.buildings.push(tier, other);
    return content;
  }

  function moveTo(sim: Simulation, smith: Entity, buildingType: number): Entity {
    const target = sim.world.create();
    sim.world.add(target, Building, { ...standingHouse(sim.content, buildingType, 1), built: ONE, level: 0 });
    sim.world.add(target, Position, { x: fx.fromInt(2), y: fx.fromInt(0) });
    assignWorker(sim.world, ctxOf(sim), {
      kind: 'assignWorker',
      entity: smith,
      building: target,
      jobPriority: [CARPENTER],
    });
    expect(sim.world.get(smith, JobAssignment).workplace).toBe(target);
    return target;
  }

  function pickFood(sim: Simulation, smith: Entity): void {
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [FOOD] });
  }

  it('keeps the pick at a workplace of the same type', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 4);
    pickFood(sim, smith);
    moveTo(sim, smith, FORGE);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[PLANK, 0]]);
  });

  it('keeps the pick on another tier of the chain', () => {
    const sim = new Simulation({ seed: 1, content: chainedContent([PLANK, FOOD]) });
    const { smith } = forge(sim, 4);
    pickFood(sim, smith);
    moveTo(sim, smith, FORGE_TIER);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[PLANK, 0]]);
  });

  it('starts fresh when the tier makes none of the picked products', () => {
    const sim = new Simulation({ seed: 1, content: chainedContent([PLANK]) });
    const { smith } = forge(sim, 4);
    pickFood(sim, smith);
    moveTo(sim, smith, FORGE_TIER);
    expect(productionCountOf(sim.world.tryGet(smith, ProductionCounters), PLANK)).toBe(PRODUCTION_UNLIMITED);
  });

  it('starts fresh at a workplace outside the chain', () => {
    const sim = new Simulation({ seed: 1, content: chainedContent([PLANK, FOOD]) });
    const { smith } = forge(sim, 4);
    pickFood(sim, smith);
    moveTo(sim, smith, OTHER_FORGE);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[FOOD, 0]]);
  });
});

describe('productionSystem - production counters', () => {
  const setCount = (sim: Simulation, entity: Entity, goodType: number, count: number): void =>
    setProductionCount(sim.world, ctxOf(sim), { kind: 'setProductionCount', entity, goodType, count });

  it('setProductionCount stores a counter, clamps it and ignores a good the workplace does not make', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 4);
    setCount(sim, smith, FOOD, 3);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[FOOD, 3]]);
    setCount(sim, smith, PLANK, -3);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([
      [PLANK, 0],
      [FOOD, 3],
    ]);
    setCount(sim, smith, FOOD, PRODUCTION_UNLIMITED + 5); // clamped to unlimited, which keeps no entry
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[PLANK, 0]]);
    setCount(sim, smith, UNMADE, 2);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[PLANK, 0]]);
    expect(productionCountOf(sim.world.get(smith, ProductionCounters), FOOD)).toBe(PRODUCTION_UNLIMITED);
  });

  it('setProductionGoods with one good is "only this product": it unlimited, every other product stopped', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 4);
    setCount(sim, smith, FOOD, 2);
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [FOOD] });
    const selection = sim.world.get(smith, ProductionCounters);
    expect(productionCountOf(selection, FOOD)).toBe(PRODUCTION_UNLIMITED);
    expect(productionCountOf(selection, PLANK)).toBe(0);
  });

  it('a counter of 2 starts exactly two cycles, then the product leaves the pool', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    setCount(sim, smith, PLANK, 0);
    setCount(sim, smith, FOOD, 2);
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(FOOD)).toBe(2); // two batches bank 17+29% bonus, short of a whole unit
    expect(stock.get(WOOD)).toBe(2); // nothing else started
    expect(stock.get(PLANK) ?? 0).toBe(0);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([
      [PLANK, 0],
      [FOOD, 0],
    ]);
  });

  it('a spent counter hands the turn to the next live product', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    setCount(sim, smith, PLANK, 1);
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(PLANK)).toBe(1);
    expect(stock.get(FOOD)).toBeGreaterThanOrEqual(3);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[PLANK, 0]]);
  });

  it('a stopped product is skipped and an unlimited one never counts down', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    setCount(sim, smith, PLANK, 0);
    runCycles(sim, 4);
    const stock = sim.world.get(f, Stockpile).amounts;
    expect(stock.get(PLANK) ?? 0).toBe(0);
    expect(stock.get(WOOD)).toBe(0);
    expect(sim.world.get(smith, ProductionCounters).counters).toEqual([[PLANK, 0]]);
  });

  it('every counter at 0 starts nothing', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 4);
    setCount(sim, smith, PLANK, 0);
    setCount(sim, smith, FOOD, 0);
    runCycles(sim, 2);
    expect(sim.world.has(f, Production)).toBe(false);
    expect(sim.world.get(f, Stockpile).amounts.get(WOOD)).toBe(4);
  });
});
