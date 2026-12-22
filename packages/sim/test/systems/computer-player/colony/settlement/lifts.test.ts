import type { ContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { aiControlEntity, Building, ComputerColony, Stockpile } from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import type { Simulation } from '../../../../../src/index.js';
import { liftColony, liftStore } from '../../../../../src/systems/computer-player/colony/settlement/lifts.js';
import { placing } from '../../../../fixtures/buildings.js';
import {
  blankColony,
  colonyContent,
  colonyWorld,
  looseColonyEnv,
} from '../../../../fixtures/colony-islands.js';
import {
  BAKERY_TOP_TYPE,
  BAKERY_TYPE,
  SEAT,
  STOCK_TOP_TYPE,
  STOCK_TYPE,
  VIKING,
  WOOD,
} from '../../support.js';

/** A store and a bakery on the east island, clear of its deposits and of each other. */
const COLONY_STORE = { x: 160, y: 64 };
const COLONY_BAKERY = { x: 160, y: 84 };
const ORIGIN = { hx: COLONY_STORE.x, hy: COLONY_STORE.y };
/** The fixture's upper bakery's bill: two wood. */
const LIFT_WOOD = 2;
const RAIDERS = 2;

function placed(sim: Simulation, buildingType: number, at: { x: number; y: number }): Entity {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    ...at,
    owner: SEAT,
    force: true,
    underConstruction: false,
  });
  sim.step();
  const found = [...sim.world.query(Building)].find(
    (e) => sim.world.get(e, Building).buildingType === buildingType,
  );
  if (found === undefined) throw new Error(`setup: no building of type ${buildingType}`);
  return found;
}

/** A running colony of the seat round a top-tier store holding `wood` and a lower-tier bakery. */
function colonyWithBakery(
  wood: number,
  content = colonyContent(),
): { sim: Simulation; store: Entity; bakery: Entity } {
  const sim = colonyWorld(7, content);
  const store = placed(sim, STOCK_TOP_TYPE, COLONY_STORE);
  const bakery = placed(sim, BAKERY_TYPE, COLONY_BAKERY);
  const terrain = sim.terrain;
  const carrier = aiControlEntity(sim.world, SEAT);
  if (terrain === undefined || carrier === null) throw new Error('setup: no terrain or AI seat');
  const land = terrain.componentOf(terrain.nodeAt(COLONY_STORE.x, COLONY_STORE.y));
  sim.world.add(carrier, ComputerColony, { colonies: [blankColony(land)], rejected: [], retryAt: 0 });
  sim.world.mut(store, Stockpile).amounts.set(WOOD, wood);
  return { sim, store, bakery };
}

function lift(sim: Simulation, buildings: readonly Entity[], raiders = 0) {
  const state = sim.world.get(aiControlEntity(sim.world, SEAT) as Entity, ComputerColony);
  const colony = { ...blankColony(state.colonies[0]?.land ?? -1) };
  if (raiders > 0) colony.threat = { at: { hx: 0, hy: 0 }, men: raiders, since: sim.tick };
  const env = looseColonyEnv(sim, colony);
  return liftColony(env, colony, { buildings, store: buildings[0] ?? null, origin: ORIGIN, plan: [] });
}

/** `content` with the store chain joined, its top tier banned for the seat's tribe when `topBanned`. */
function chainedStores(content: ContentSet, topBanned = false): ContentSet {
  const buildings = content.buildings.map((b) =>
    b.typeId === STOCK_TYPE ? { ...b, upgradeTarget: STOCK_TOP_TYPE } : b,
  );
  if (!topBanned) return { ...content, buildings };
  const all = <T extends { readonly typeId: number }>(rows: readonly T[]) => rows.map((r) => r.typeId);
  const tribes = content.tribes.map((t) =>
    t.typeId === VIKING
      ? {
          ...t,
          permissions: {
            job: all(content.jobs),
            house: all(buildings).filter((id) => id !== STOCK_TOP_TYPE),
            good: all(content.goods),
          },
        }
      : t,
  );
  return { ...content, buildings, tribes };
}

/** A running colony of the seat on the east island round a built base-tier store holding `wood`. */
function colonyWithStore(content: ContentSet, wood: number): { sim: Simulation; store: Entity } {
  const sim = colonyWorld(7, content);
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, STOCK_TYPE, VIKING),
    ...COLONY_STORE,
    owner: SEAT,
    force: true,
    underConstruction: false,
  });
  sim.step();
  const terrain = sim.terrain;
  const carrier = aiControlEntity(sim.world, SEAT);
  if (terrain === undefined || carrier === null) throw new Error('setup: no terrain or AI seat');
  const land = terrain.componentOf(terrain.nodeAt(COLONY_STORE.x, COLONY_STORE.y));
  sim.world.add(carrier, ComputerColony, { colonies: [blankColony(land)], rejected: [], retryAt: 0 });
  const store = [...sim.world.query(Building)].find(
    (e) => sim.world.get(e, Building).buildingType === STOCK_TYPE,
  );
  if (store === undefined) throw new Error('setup: no store');
  sim.world.mut(store, Stockpile).amounts.set(WOOD, wood);
  return { sim, store };
}

function liftStoreOf(sim: Simulation, store: Entity, raiders = 0) {
  const state = sim.world.get(aiControlEntity(sim.world, SEAT) as Entity, ComputerColony);
  const colony = { ...blankColony(state.colonies[0]?.land ?? -1) };
  if (raiders > 0) colony.threat = { at: { hx: 0, hy: 0 }, men: raiders, since: sim.tick };
  const env = looseColonyEnv(sim, colony);
  return liftStore(env, colony, { buildings: [store], store, origin: ORIGIN, plan: [] });
}

describe('a colony lift', () => {
  it('raises a workshop placed below its chain top once the stores hold the bill and no raider is about', () => {
    const { sim, store, bakery } = colonyWithBakery(LIFT_WOOD);
    expect(lift(sim, [store, bakery])).toEqual([
      { kind: 'upgradeBuilding', building: bakery, target: BAKERY_TOP_TYPE },
    ]);
    expect(lift(sim, [store, bakery], RAIDERS)).toEqual([]);
  });

  it('waits for the bill in the colony’s stores', () => {
    const { sim, store, bakery } = colonyWithBakery(LIFT_WOOD - 1);
    expect(lift(sim, [store, bakery])).toEqual([]);
  });
});

describe('a colony warehouse', () => {
  it('placed lower goes straight to the top tier once its own pile holds the bill and no raider is about', () => {
    const { sim, store } = colonyWithStore(chainedStores(colonyContent()), LIFT_WOOD);
    expect(liftStoreOf(sim, store)).toEqual([
      { kind: 'upgradeBuilding', building: store, target: STOCK_TOP_TYPE },
    ]);
    expect(liftStoreOf(sim, store, RAIDERS)).toEqual([]);
    sim.world.mut(store, Stockpile).amounts.set(WOOD, LIFT_WOOD - 1);
    expect(liftStoreOf(sim, store)).toEqual([]);
  });
});
