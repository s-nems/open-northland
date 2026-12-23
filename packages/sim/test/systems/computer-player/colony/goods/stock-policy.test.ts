import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { aiControlEntity, ComputerColony } from '../../../../../src/components/index.js';
import { NO_COMPONENT } from '../../../../../src/nav/terrain/index.js';
import { everyBuildingOf } from '../../../../../src/systems/ai-shared/home-roster.js';
import {
  type ColonyStockPolicy,
  chainIntermediates,
  colonyStockPolicy,
  colonyStockReadsOf,
  type StockPolicyRead,
  WORKSHOP_INPUT_FLOOR,
} from '../../../../../src/systems/computer-player/colony/goods/stock-policy.js';
import { colonists } from '../../../../../src/systems/computer-player/colony/roster.js';
import { placing } from '../../../../fixtures/buildings.js';
import {
  blankColony,
  colonyContent,
  colonyWorld,
  editColony,
  FOOD,
  looseColonyEnv,
  WHEAT,
} from '../../../../fixtures/colony-islands.js';
import { withLooks } from '../../../../fixtures/content/looks.js';
import { CIVILIST, FARM_TYPE, MILL_TYPE, SEAT, VIKING } from '../../support.js';

const WOOD = 1;
const BRICK = 2;
const SHOES = 3;
const LEATHER = 5;
const HANDCART = 7;
const GOLD = 8;
const WOOD_FLOOR = 20;
const BRICK_FLOOR = 15;
const SHOES_RESERVE = 4;
const HOME_KEEPS = 9;
/** A spot on the colony fixture's east island, in half-cell nodes. */
const EAST_ISLAND_AT = { x: 160, y: 40 };
/** More colonists than the larder's old cap of 40 food fed at three units each. */
const MOUTHS = 20;
const MOUTHS_A_ROW = 5;
const MOUTH_STEP = 4;
/** The food a colonist eats over a trader round. */
const FOOD_PER_MOUTH_ROUND = 3;
const FLOUR = 48;
const MILL_TICKS = 60;
const SEED = 7;
/** Where the chain's workshops stand, a row on open ground, in half-cell nodes. */
const CHAIN_AT = { x: 170, y: 100 };
const CHAIN_STEP = 12;

function read(overrides: Partial<StockPolicyRead> = {}): StockPolicyRead {
  return {
    buildingFloor: new Map([
      [WOOD, WOOD_FLOOR],
      [BRICK, BRICK_FLOOR],
    ]),
    plainFloor: new Map([
      [WOOD, WOOD_FLOOR],
      [BRICK, BRICK_FLOOR],
    ]),
    settlerReserve: new Map([[SHOES, SHOES_RESERVE]]),
    wants: new Map(),
    workshopInputs: new Map(),
    makes: new Set(),
    held: new Map(),
    keptOnColony: new Set(),
    outboundNow: new Set(),
    homeKeep: () => HOME_KEEPS,
    homeWants: new Set(),
    siteLack: new Map(),
    ...overrides,
  };
}

const inboundOf = (policy: ColonyStockPolicy, good: number) => policy.inbound.find((m) => m.good === good);
const outboundOf = (policy: ColonyStockPolicy, good: number) => policy.outbound.find((m) => m.good === good);

describe('a colony stock policy', () => {
  it('moves a good it both makes and is filled up to one way at a time, meeting at the floor', () => {
    const at = (held: number, sending: boolean) =>
      colonyStockPolicy(
        read({
          makes: new Set([WOOD]),
          held: new Map([[WOOD, held]]),
          outboundNow: new Set(sending ? [WOOD] : []),
        }),
      );
    for (const policy of [at(WOOD_FLOOR - 1, true), at(WOOD_FLOOR, false)]) {
      expect(inboundOf(policy, WOOD)?.upTo).toBe(WOOD_FLOOR);
      expect(outboundOf(policy, WOOD)).toBeUndefined();
    }
    for (const policy of [at(WOOD_FLOOR + 1, false), at(WOOD_FLOOR, true)]) {
      expect(outboundOf(policy, WOOD)?.keep).toBe(WOOD_FLOOR);
      expect(inboundOf(policy, WOOD)).toBeUndefined();
    }
  });

  it('brings in the inputs of its workshops at a small floor, unless it makes them', () => {
    const policy = colonyStockPolicy(
      read({
        workshopInputs: new Map([
          [LEATHER, 0],
          [GOLD, 0],
        ]),
        makes: new Set([GOLD]),
      }),
    );
    expect(inboundOf(policy, LEATHER)).toEqual({
      good: LEATHER,
      upTo: WORKSHOP_INPUT_FLOOR,
      keep: HOME_KEEPS,
    });
    expect(inboundOf(policy, GOLD)).toBeUndefined();
    expect(outboundOf(policy, GOLD)).toEqual({ good: GOLD, keep: WORKSHOP_INPUT_FLOOR });
  });

  it('never sends what it keeps or what home brought it, and sends what it gathered', () => {
    const policy = colonyStockPolicy(
      read({
        makes: new Set([HANDCART]),
        keptOnColony: new Set([HANDCART]),
        held: new Map([
          [HANDCART, 2],
          [SHOES, 2 * SHOES_RESERVE],
          [GOLD, 3],
        ]),
      }),
    );
    expect(outboundOf(policy, HANDCART)).toBeUndefined();
    expect(outboundOf(policy, SHOES)).toBeUndefined();
    expect(outboundOf(policy, GOLD)).toEqual({ good: GOLD, keep: 0 });
  });
});

describe("a colony's sites", () => {
  it('ask what they lack past the colony store with nothing kept at home, and only that much', () => {
    const policy = colonyStockPolicy(read({ siteLack: new Map([[BRICK, 2]]), held: new Map([[BRICK, 1]]) }));
    expect(inboundOf(policy, BRICK)).toEqual({ good: BRICK, upTo: 2, keep: 0 });
    const covered = colonyStockPolicy(read({ siteLack: new Map([[BRICK, 2]]), held: new Map([[BRICK, 2]]) }));
    expect(inboundOf(covered, BRICK)).toEqual({ good: BRICK, upTo: BRICK_FLOOR, keep: HOME_KEEPS });
  });

  it('give way to home: what home lacks goes home above the colony floor, and none is asked of home', () => {
    const homeShort = { homeWants: new Set([WOOD]), siteLack: new Map([[WOOD, 3]]) };
    const surplus = colonyStockPolicy(
      read({ ...homeShort, makes: new Set([WOOD]), held: new Map([[WOOD, WOOD_FLOOR + 5]]) }),
    );
    expect(outboundOf(surplus, WOOD)).toEqual({ good: WOOD, keep: WOOD_FLOOR });
    const short = colonyStockPolicy(read({ ...homeShort, held: new Map([[WOOD, 1]]) }));
    expect(inboundOf(short, WOOD)).toEqual({ good: WOOD, upTo: WOOD_FLOOR, keep: HOME_KEEPS });
  });
});

describe("a colony's own chain", () => {
  /** The fixture's farm growing wheat, flagged an input good, and a mill grinding it into flour. */
  function chainContent(flagged: boolean) {
    const content = colonyContent();
    return parseContentSet(
      withLooks({
        ...content,
        goods: [
          ...content.goods.map((g) =>
            g.typeId === WHEAT ? { ...g, classification: { ...g.classification, inputGood: flagged } } : g,
          ),
          { typeId: FLOUR, id: 'flour', weight: 1 },
        ],
        buildings: content.buildings.map((b) => {
          if (b.typeId === FARM_TYPE) return { ...b, produces: [WHEAT] };
          if (b.typeId !== MILL_TYPE) return b;
          const recipe = {
            inputs: [{ goodType: WHEAT, amount: 1 }],
            outputs: [{ goodType: FLOUR, amount: 1 }],
          };
          return { ...b, recipes: [{ ...recipe, ticks: MILL_TICKS }] };
        }),
      }),
    );
  }

  function chainOf(flagged: boolean, buildings: readonly { type: number; site: boolean }[]) {
    const sim = colonyWorld(SEED, chainContent(flagged));
    buildings.forEach(({ type, site }, i) => {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, type, VIKING),
        x: CHAIN_AT.x + i * CHAIN_STEP,
        y: CHAIN_AT.y,
        owner: SEAT,
        force: true,
        underConstruction: site,
      });
    });
    sim.step();
    const env = looseColonyEnv(sim, blankColony(NO_COMPONENT));
    return chainIntermediates(env, everyBuildingOf(sim.world, SEAT));
  }

  it('keeps an input good one of its workshops makes while another of them, a site too, takes it in', () => {
    const farm = { type: FARM_TYPE, site: false };
    expect(chainOf(true, [farm, { type: MILL_TYPE, site: true }]).has(WHEAT)).toBe(true);
    expect(chainOf(true, [farm, { type: MILL_TYPE, site: false }]).has(WHEAT)).toBe(true);
    expect(chainOf(true, [farm]).has(WHEAT)).toBe(false);
    expect(
      chainOf(true, [
        { type: FARM_TYPE, site: true },
        { type: MILL_TYPE, site: false },
      ]).has(WHEAT),
    ).toBe(false);
  });
});

describe("a colony's larder", () => {
  it('asks the food its people eat over a trader round, three units a mouth with no cap', () => {
    const sim = colonyWorld();
    const carrier = aiControlEntity(sim.world, SEAT);
    const terrain = sim.terrain;
    if (carrier === null || terrain === undefined) throw new Error('setup: no AI seat or terrain');
    const land = terrain.componentOf(terrain.nodeAt(EAST_ISLAND_AT.x, EAST_ISLAND_AT.y));
    const colony = blankColony(land);
    sim.world.add(carrier, ComputerColony, { colonies: [colony], rejected: [], retryAt: 0 });
    for (let i = 0; i < MOUTHS; i++)
      sim.enqueueSetup({
        kind: 'spawnSettler',
        jobType: CIVILIST,
        x: EAST_ISLAND_AT.x + MOUTH_STEP * (i % MOUTHS_A_ROW),
        y: EAST_ISLAND_AT.y + MOUTH_STEP * Math.floor(i / MOUTHS_A_ROW),
        tribe: VIKING,
        owner: SEAT,
      });
    sim.step();
    const env = looseColonyEnv(sim, editColony(sim));
    expect(colonists(env)).toHaveLength(MOUTHS);

    const policy = colonyStockPolicy({ ...colonyStockReadsOf(env), outboundNow: new Set() });

    expect(inboundOf(policy, FOOD)?.upTo).toBe(FOOD_PER_MOUTH_ROUND * MOUTHS);
  });
});
