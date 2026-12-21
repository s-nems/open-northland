import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  MAX_PRODUCTION_COST_FACTOR,
  MAX_STORAGE_CAPACITY_FACTOR,
  Stockpile,
  setCustomRules,
} from '../../../src/components/index.js';
import { Simulation } from '../../../src/index.js';
import { StoreSinks } from '../../../src/systems/settlers/targets/stores/sinks.js';
import { slottedGoods, stockCapacity, UNLIMITED_STOCK_CAPACITY } from '../../../src/systems/stores/index.js';
import { placing } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import {
  buildingAt,
  ctxOf,
  grassMap,
  HEADQUARTERS,
  PLANK,
  SAWMILL,
  VIKING,
  WOOD,
} from '../economy/production/producer-supply/support.js';

const HEADQUARTERS_WOOD_SLOT = 150;
const SAWMILL_WOOD_SLOT = 20;
const SAWMILL_PLANK_SLOT = 20;
const FACTOR = 3;
/** A sawmill batch's wood that its shelf holds once but not at the dearest production cost. */
const BATCH_WOOD = 10;

/** {@link testContent} with the sawmill's batch taking {@link BATCH_WOOD} wood. */
function dearSawmillContent(): ContentSet {
  const base = testContent();
  return {
    ...base,
    buildings: base.buildings.map((building) =>
      building.typeId !== SAWMILL
        ? building
        : {
            ...building,
            recipes: building.recipes.map((recipe) => ({
              ...recipe,
              inputs: recipe.inputs.map((input) =>
                input.goodType === WOOD ? { ...input, amount: BATCH_WOOD } : input,
              ),
            })),
          },
    ),
  };
}

describe('the storage capacity rule', () => {
  it('multiplies the storage buildings and leaves every other shelf as declared', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const hq = buildingAt(sim, HEADQUARTERS, 2, 0);
    const sawmill = buildingAt(sim, SAWMILL, 6, 0);
    sim.enqueueSetup({ kind: 'setStorageCapacity', factor: FACTOR });
    // Past the cap: skipped, the factor before it stands.
    sim.enqueueSetup({ kind: 'setStorageCapacity', factor: MAX_STORAGE_CAPACITY_FACTOR + 1 });
    sim.enqueueSetup({ kind: 'debugFillStockpile', target: hq, goodType: WOOD });
    sim.step();
    const ctx = ctxOf(sim);
    expect(stockCapacity(sim.world, ctx, hq, WOOD)).toBe(FACTOR * HEADQUARTERS_WOOD_SLOT);
    expect(stockCapacity(sim.world, ctx, sawmill, WOOD)).toBe(SAWMILL_WOOD_SLOT);
    expect(sim.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(FACTOR * HEADQUARTERS_WOOD_SLOT);
  });

  it('reopens a store full at the old factor to deliveries once the factor rises', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const hq = buildingAt(sim, HEADQUARTERS, 2, 0, [[WOOD, HEADQUARTERS_WOOD_SLOT]]);
    sim.step();
    const accepts = (): boolean => StoreSinks.of(sim.world, ctxOf(sim)).sinks(WOOD, false).has(hq);
    expect(accepts()).toBe(false);
    sim.enqueueSetup({ kind: 'setStorageCapacity', factor: FACTOR });
    sim.step();
    expect(accepts()).toBe(true);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('stocks a pre-filled placement to the multiplied slot', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    sim.enqueueSetup({ kind: 'setStorageCapacity', factor: FACTOR });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: 4,
      y: 0,
      force: true,
      fillStock: true,
    });
    sim.step();
    const [hq] = [...sim.world.query(Building)].filter(
      (e) => sim.world.get(e, Building).buildingType === HEADQUARTERS,
    );
    if (hq === undefined) throw new Error('the headquarters stands');
    expect(sim.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(FACTOR * HEADQUARTERS_WOOD_SLOT);
  });
});

describe('a store its map leaves without a stock limit', () => {
  it('fills each good it takes to the unlimited ceiling, still refuses the rest, and starts full at its slots', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HEADQUARTERS, VIKING),
      x: 4,
      y: 0,
      force: true,
      fillStock: true,
      noStockLimit: true,
    });
    sim.step();
    const [hq] = [...sim.world.query(Building)].filter(
      (e) => sim.world.get(e, Building).buildingType === HEADQUARTERS,
    );
    if (hq === undefined) throw new Error('the headquarters stands');
    const ctx = ctxOf(sim);
    expect(sim.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HEADQUARTERS_WOOD_SLOT);
    expect(stockCapacity(sim.world, ctx, hq, WOOD)).toBe(UNLIMITED_STOCK_CAPACITY);
    const taken = new Set(slottedGoods(sim.world, ctx, hq));
    const refused = sim.content.goods.find((good) => !taken.has(good.typeId));
    if (refused === undefined) throw new Error('the headquarters refuses some good');
    expect(stockCapacity(sim.world, ctx, hq, refused.typeId)).toBe(0);
    expect(StoreSinks.of(sim.world, ctx).sinks(WOOD, false).has(hq)).toBe(true);
  });
});

describe('a workshop shelf under the production cost rule', () => {
  it('holds at least one batch of each input, and stays as declared below that', () => {
    const sim = new Simulation({ seed: 1, content: dearSawmillContent(), map: grassMap(8, 1) });
    const sawmill = buildingAt(sim, SAWMILL, 6, 0);
    const ctx = ctxOf(sim);
    expect(stockCapacity(sim.world, ctx, sawmill, WOOD)).toBe(SAWMILL_WOOD_SLOT);
    setCustomRules(sim.world, { productionCostFactor: MAX_PRODUCTION_COST_FACTOR });
    expect(stockCapacity(sim.world, ctx, sawmill, WOOD)).toBe(MAX_PRODUCTION_COST_FACTOR * BATCH_WOOD);
    // The plank is no input, so its shelf keeps its size.
    expect(stockCapacity(sim.world, ctx, sawmill, PLANK)).toBe(SAWMILL_PLANK_SLOT);
  });
});
