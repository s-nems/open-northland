import { describe, expect, it } from 'vitest';
import {
  Building,
  JobAssignment,
  Owner,
  Position,
  Stockpile,
  setSettlerJob,
  setStockAmount,
  UnderConstruction,
  WorkFlag,
} from '../../../../../src/components/index.js';
import { ZERO } from '../../../../../src/core/fixed.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import { fx, ONE, Simulation } from '../../../../../src/index.js';
import { gatheringTradeOf } from '../../../../../src/systems/economy/gather-goods.js';
import { bindFreshFlag, relocateWorkFlag } from '../../../../../src/systems/economy/work-flag.js';
import { productionSystem } from '../../../../../src/systems/index.js';
import { setProductionCount, setProductionGoods } from '../../../../../src/systems/orders/index.js';
import { standingHouse } from '../../../../fixtures/buildings.js';
import { testContent } from '../../../../fixtures/content.js';
import { nextTickCtxOf } from '../../../../fixtures/context.js';
import { grassCellMap } from '../../../../fixtures/terrain.js';
import { CARPENTER, ctxOf, PLANK_GATE_EARNED, SAWMILL, spawnSettler, WOOD, WOODCUTTER } from './support.js';

// The fixture forge (typeId 9): one carpenter operator, wood -> plank (2) and wood -> food_simple (3).
const FORGE = 9;
const PLANK = 2;
const FOOD = 3;
/** The forge's shelf capacity for each of its products. */
const SHELF_CAPACITY = 20;

function forge(sim: Simulation, wood: number): { forge: Entity; smith: Entity; woodcutter: Entity } {
  const woodcutter = spawnSettler(sim, WOODCUTTER, 9, 9); // the tech enabler for plank
  const building = sim.world.create();
  sim.world.add(building, Building, { ...standingHouse(sim.content, FORGE, 1), built: ONE, level: 0 });
  sim.world.add(building, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
  sim.world.add(building, Stockpile, { amounts: new Map([[WOOD, wood]]) });
  const smith = spawnSettler(sim, CARPENTER, 0, 0, PLANK_GATE_EARNED);
  sim.world.add(smith, Owner, { player: 0 });
  sim.world.add(smith, JobAssignment, { workplace: building });
  return { forge: building, smith, woodcutter };
}

describe('Simulation.workStatus - why a craft worker works or idles', () => {
  it('names the product of the running cycle', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 2);
    expect(sim.workStatus(smith)).toBeUndefined(); // about to start: nothing to report
    productionSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.workStatus(smith)).toEqual({ kind: 'crafting', goodType: PLANK });
  });

  it('names the next product that waits for its inputs', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 0);
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [FOOD] });
    expect(sim.workStatus(smith)).toEqual({
      kind: 'waitingInput',
      goodType: FOOD,
      // The plank's enabling woodcutter gathers wood with nothing to confine it.
      missingInputs: [
        { goodType: WOOD, required: 1, available: 0, missing: 1, source: 'inReach', gatheredBy: 'collector' },
      ],
    });
  });

  it('updates missing quantities without mutating state and resumes after inputs arrive', () => {
    const base = testContent();
    const content = {
      ...base,
      buildings: base.buildings.map((building) =>
        building.typeId === FORGE
          ? {
              ...building,
              recipes: building.recipes.map((recipe) => ({
                ...recipe,
                inputs: [
                  { goodType: WOOD, amount: 3 },
                  { goodType: 4, amount: 2 },
                ],
              })),
            }
          : building,
      ),
    };
    const sim = new Simulation({ seed: 1, content });
    const { forge: f, smith } = forge(sim, 1);
    setProductionGoods(sim.world, ctxOf(sim), { kind: 'setProductionGoods', entity: smith, goods: [FOOD] });
    const before = sim.hashState();
    expect(sim.workStatus(smith)).toEqual({
      kind: 'waitingInput',
      goodType: FOOD,
      missingInputs: [
        { goodType: WOOD, required: 3, available: 1, missing: 2, source: 'inReach', gatheredBy: 'collector' },
        { goodType: 4, required: 2, available: 0, missing: 2, source: 'none', gatheredBy: 'collector' },
      ],
    });
    expect(sim.hashState()).toBe(before);
    setStockAmount(sim.world, f, WOOD, 3);
    setStockAmount(sim.world, f, 4, 2);
    expect(sim.workStatus(smith)).toBeUndefined();
    productionSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.workStatus(smith)).toEqual({ kind: 'crafting', goodType: FOOD });
  });

  it('reports a full output when every product in the rotation has no shelf room', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 2);
    const stock = sim.world.mut(f, Stockpile).amounts;
    stock.set(PLANK, SHELF_CAPACITY);
    stock.set(FOOD, SHELF_CAPACITY);
    expect(sim.workStatus(smith)).toEqual({
      kind: 'outputFull',
      outputs: [PLANK, FOOD].map((goodType) => ({
        goodType,
        available: SHELF_CAPACITY,
        capacity: SHELF_CAPACITY,
        required: 1,
        destination: 'none',
      })),
    });
  });

  it('reports nothing selected when every counter is 0', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { smith } = forge(sim, 2);
    for (const goodType of [PLANK, FOOD]) {
      setProductionCount(sim.world, ctxOf(sim), {
        kind: 'setProductionCount',
        entity: smith,
        goodType,
        count: 0,
      });
    }
    expect(sim.workStatus(smith)).toEqual({ kind: 'nothingSelected' });
  });

  it('reports a workplace still under construction', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const { forge: f, smith } = forge(sim, 2);
    sim.world.add(f, UnderConstruction, { labor: ZERO });
    expect(sim.workStatus(smith)).toEqual({ kind: 'workplaceUnderConstruction' });
  });

  it('reports a tradeless adult and an unposted craft worker', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const unposted = spawnSettler(sim, CARPENTER, 0, 0);
    expect(sim.workStatus(unposted)).toEqual({ kind: 'noWorkplace' });
    const tradeless = spawnSettler(sim, CARPENTER, 1, 0);
    setSettlerJob(sim.world, tradeless, null);
    expect(sim.workStatus(tradeless)).toEqual({ kind: 'noJob' });
  });

  it('names the kind of trade that gathers a missing input, and none for one a building type makes', () => {
    const MEAT = 21;
    const content = testContent();
    const ctx = { content };
    expect(gatheringTradeOf(ctx, WOOD)).toBe('collector');
    expect(gatheringTradeOf(ctx, MEAT)).toBe('hunter');
    expect(gatheringTradeOf(ctx, PLANK)).toBeNull();
    const meatFarm = {
      content: {
        ...content,
        buildings: content.buildings.map((b) => (b.typeId === SAWMILL ? { ...b, produces: [MEAT] } : b)),
      },
    };
    expect(gatheringTradeOf(meatFarm, MEAT)).toBeNull();
  });
});

describe('Simulation.workStatus - stores outside the signpost area', () => {
  // The walk range is 50 hex nodes, 25 tiles east-west; the forge stands at tile 0 with no signposts.
  const IN_AREA = 6;
  const OUT_OF_AREA = 40;
  /** Inside the smith's 50-node walk range, past the 40-node goods search from the forge's door. */
  const PAST_GOODS_SEARCH = 22;
  const HEADQUARTERS = 1;
  const RIVAL = 1;
  /** More rival stores than one diagnosis weighs. */
  const RIVAL_STORES = 140;
  /** More of the side's stores, or of its gatherers, than one diagnosis weighs one by one. */
  const PAST_CAP = 140;
  /** Wood in a headquarters, and the storage minimum above it that holds all of it back. */
  const STORED_WOOD = 5;
  const WOOD_MINIMUM = 10;
  const CARRIER = 36;

  function confinedForge(
    wood: number,
    content = testContent(),
  ): { sim: Simulation; forge: Entity; smith: Entity; woodcutter: Entity } {
    const sim = new Simulation({ seed: 1, content, map: grassCellMap(96, 8) });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.step();
    return { sim, ...forge(sim, wood) };
  }

  /** Hand the plank's enabling woodcutter to a rival, so nobody of the forge's side gathers wood. */
  function rivalWoodcutter(sim: Simulation, woodcutter: Entity): void {
    sim.world.add(woodcutter, Owner, { player: RIVAL });
  }

  function storeAt(sim: Simulation, x: number, amounts: readonly [number, number][] = []): Entity {
    const store = sim.world.create();
    sim.world.add(store, Position, { x: fx.fromInt(x), y: fx.fromInt(2) });
    sim.world.add(store, Stockpile, { amounts: new Map(amounts) });
    if (amounts.length === 0) {
      sim.world.add(store, Building, {
        ...standingHouse(sim.content, HEADQUARTERS, 1),
        built: ONE,
        level: 0,
      });
    }
    return store;
  }

  it('names the product no store within reach takes, and a full shelf once one is in reach', () => {
    const { sim, forge: f, smith } = confinedForge(2);
    const stock = sim.world.mut(f, Stockpile).amounts;
    stock.set(PLANK, SHELF_CAPACITY);
    stock.set(FOOD, SHELF_CAPACITY);
    storeAt(sim, OUT_OF_AREA);
    expect(sim.workStatus(smith)).toEqual({
      kind: 'noOutputDestination',
      goodType: PLANK,
      reason: 'outOfReach',
    });
    storeAt(sim, IN_AREA);
    expect(sim.workStatus(smith)).toMatchObject({
      kind: 'outputFull',
      outputs: [
        { goodType: PLANK, destination: 'inReach' },
        { goodType: FOOD, destination: 'inReach' },
      ],
    });
  });

  it('marks a missing input that only lies outside the area', () => {
    const { sim, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    storeAt(sim, OUT_OF_AREA, [[WOOD, 5]]);
    expect(sim.workStatus(smith)).toMatchObject({
      kind: 'waitingInput',
      missingInputs: [{ goodType: WOOD, source: 'outOfReach' }],
    });
    storeAt(sim, IN_AREA, [[WOOD, 5]]);
    expect(sim.workStatus(smith)).toMatchObject({
      kind: 'waitingInput',
      missingInputs: [{ goodType: WOOD, source: 'inReach' }],
    });
  });

  /** The fixture with its sawmill turning wood out too, so an empty one is a wood producer. */
  function woodProducingContent() {
    const base = testContent();
    return {
      ...base,
      buildings: base.buildings.map((b) => (b.typeId === SAWMILL ? { ...b, produces: [WOOD] } : b)),
    };
  }

  function producerAt(sim: Simulation, x: number, staffed: boolean, jobType = CARPENTER): Entity {
    const producer = sim.world.create();
    sim.world.add(producer, Building, { ...standingHouse(sim.content, SAWMILL, 1), built: ONE, level: 0 });
    sim.world.add(producer, Position, { x: fx.fromInt(x), y: fx.fromInt(2) });
    sim.world.add(producer, Stockpile, { amounts: new Map() });
    if (staffed) {
      const worker = spawnSettler(sim, jobType, x, 2);
      sim.world.add(worker, JobAssignment, { workplace: producer });
    }
    return producer;
  }

  function sourceOfWood(sim: Simulation, smith: Entity): string | undefined {
    const status = sim.workStatus(smith);
    return status?.kind === 'waitingInput' ? status.missingInputs[0]?.source : undefined;
  }

  it('counts a staffed workplace in reach that makes the input as its source, though its shelf is empty', () => {
    const { sim, smith, woodcutter } = confinedForge(0, woodProducingContent());
    rivalWoodcutter(sim, woodcutter);
    // Reading the diagnosis leaves the state as it was.
    const sourceOfWood = () => {
      const before = sim.hashState();
      const status = sim.workStatus(smith);
      expect(sim.hashState()).toBe(before);
      return status?.kind === 'waitingInput' ? status.missingInputs[0]?.source : undefined;
    };
    producerAt(sim, IN_AREA, false);
    expect(sourceOfWood()).toBe('none');
    producerAt(sim, OUT_OF_AREA, true);
    expect(sourceOfWood()).toBe('outOfReach');
    producerAt(sim, IN_AREA + 1, true);
    expect(sourceOfWood()).toBe('inReach');
  });

  it('never counts a workplace staffed only by its carrier as a producer', () => {
    const { sim, smith, woodcutter } = confinedForge(0, woodProducingContent());
    rivalWoodcutter(sim, woodcutter);
    producerAt(sim, IN_AREA, true, CARRIER);
    expect(sourceOfWood(sim, smith)).toBe('none');
  });

  it('counts a gatherer of the input as its source: one banking at a store, then the workshop own', () => {
    const { sim, forge: f, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    expect(sourceOfWood(sim, smith)).toBe('none');
    const remote = storeAt(sim, OUT_OF_AREA);
    const storeGatherer = spawnSettler(sim, WOODCUTTER, OUT_OF_AREA, 2);
    sim.world.add(storeGatherer, Owner, { player: 0 });
    sim.world.add(storeGatherer, JobAssignment, { workplace: remote });
    expect(sourceOfWood(sim, smith)).toBe('outOfReach');
    const own = spawnSettler(sim, WOODCUTTER, 0, 0);
    sim.world.add(own, Owner, { player: 0 });
    sim.world.add(own, JobAssignment, { workplace: f });
    const before = sim.hashState();
    expect(sourceOfWood(sim, smith)).toBe('inReach');
    expect(sim.hashState()).toBe(before);
    // A trade change takes the gatherer out of the index.
    setSettlerJob(sim.world, own, CARPENTER);
    expect(sourceOfWood(sim, smith)).toBe('outOfReach');
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('counts no gatherer posted where its good is not stocked, nor one posted at a site still going up', () => {
    const GRANARY = 6;
    const WAREHOUSE = 7;
    const { sim, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    const postedAt = (buildingType: number): Entity => {
      const building = sim.world.create();
      sim.world.add(building, Building, {
        ...standingHouse(sim.content, buildingType, 1),
        built: ONE,
        level: 0,
      });
      sim.world.add(building, Position, { x: fx.fromInt(IN_AREA), y: fx.fromInt(2) });
      sim.world.add(building, Stockpile, { amounts: new Map() });
      const gatherer = spawnSettler(sim, WOODCUTTER, IN_AREA, 2);
      sim.world.add(gatherer, Owner, { player: 0 });
      sim.world.add(gatherer, JobAssignment, { workplace: building });
      return building;
    };
    // The granary stocks only wheat, so its woodcutter forages nothing.
    postedAt(GRANARY);
    expect(sourceOfWood(sim, smith)).toBe('none');
    const site = postedAt(WAREHOUSE);
    sim.world.add(site, UnderConstruction, { labor: ZERO });
    expect(sourceOfWood(sim, smith)).toBe('none');
    sim.world.remove(site, UnderConstruction);
    expect(sourceOfWood(sim, smith)).toBe('inReach');
  });

  it('judges an unposted gatherer by the flag it banks at, not by where it fells', () => {
    // The flag stands within the forge door's goods search, its woodcutter fells past the smith's area.
    const FLAG_IN_REACH = 16;
    const FELLING_OUT_OF_AREA = 34;
    const { sim, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    storeAt(sim, IN_AREA);
    const roamer = spawnSettler(sim, WOODCUTTER, FELLING_OUT_OF_AREA, 2);
    sim.world.add(roamer, Owner, { player: 0 });
    bindFreshFlag(sim.world, ctxOf(sim), roamer, { x: fx.fromInt(FLAG_IN_REACH), y: fx.fromInt(2) });
    expect(sourceOfWood(sim, smith)).toBe('inReach');
    const flag = sim.world.get(roamer, WorkFlag).flag;
    relocateWorkFlag(sim.world, flag, { x: fx.fromInt(OUT_OF_AREA), y: fx.fromInt(2) }, roamer);
    expect(sourceOfWood(sim, smith)).toBe('outOfReach');
  });

  it('judges an input from the workshop door through the goods search, which the signpost area outruns', () => {
    const { sim, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    storeAt(sim, PAST_GOODS_SEARCH, [[WOOD, 5]]);
    expect(sourceOfWood(sim, smith)).toBe('outOfReach');
    storeAt(sim, IN_AREA, [[WOOD, 5]]);
    expect(sourceOfWood(sim, smith)).toBe('inReach');
  });

  it('claims no reach for stock the storage minimum holds back, which the fetch never takes', () => {
    const { sim, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    const setMinimum = (amount: number): void => {
      sim.enqueueSetup({ kind: 'setStorageMinimum', player: 0, goodType: WOOD, amount });
      sim.step();
    };
    setMinimum(WOOD_MINIMUM);
    const headquarters = storeAt(sim, IN_AREA);
    sim.world.add(headquarters, Owner, { player: 0 });
    setStockAmount(sim.world, headquarters, WOOD, STORED_WOOD);
    expect(sourceOfWood(sim, smith)).toBe('undecided');
    setMinimum(0);
    expect(sourceOfWood(sim, smith)).toBe('inReach');
  });

  it('finds an input out of reach past any number of stores beyond the search', () => {
    const { sim, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    for (let i = 0; i < PAST_CAP; i++) storeAt(sim, OUT_OF_AREA, [[WOOD, 5]]);
    expect(sourceOfWood(sim, smith)).toBe('outOfReach');
  });

  it('claims neither reach of an input past more gatherers than it weighs, none of them in reach', () => {
    const { sim, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    for (let i = 0; i < PAST_CAP; i++) {
      sim.world.add(spawnSettler(sim, WOODCUTTER, OUT_OF_AREA, 2), Owner, { player: 0 });
    }
    expect(sourceOfWood(sim, smith)).toBe('undecided');
  });

  it('weighs the own side stores past any number of rival stores', () => {
    const { sim, smith, woodcutter } = confinedForge(0);
    rivalWoodcutter(sim, woodcutter);
    for (let i = 0; i < RIVAL_STORES; i++) {
      sim.world.add(storeAt(sim, IN_AREA, [[WOOD, 5]]), Owner, { player: RIVAL });
    }
    sim.world.add(storeAt(sim, OUT_OF_AREA, [[WOOD, 5]]), Owner, { player: 0 });
    expect(sourceOfWood(sim, smith)).toBe('outOfReach');
  });

  it('names a full shelf no store takes as having no destination at all', () => {
    const { sim, forge: f, smith } = confinedForge(2);
    const stock = sim.world.mut(f, Stockpile).amounts;
    stock.set(PLANK, SHELF_CAPACITY);
    stock.set(FOOD, SHELF_CAPACITY);
    expect(sim.workStatus(smith)).toMatchObject({
      kind: 'outputFull',
      outputs: [
        { goodType: PLANK, destination: 'none' },
        { goodType: FOOD, destination: 'none' },
      ],
    });
  });
});
