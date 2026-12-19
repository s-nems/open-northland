import { describe, expect, it } from 'vitest';
import {
  Age,
  ensureEquipment,
  Female,
  HISTORY_SAMPLE_TICKS,
  Owner,
  soldierKitKey,
  writeEquipSlot,
} from '../../../src/components/index.js';
import { ZERO } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  playerHistory,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../../src/index.js';
import { MEAL_UNITS, takeMealUnit } from '../../../src/systems/settlers/atomics/effects/goods/consume.js';
import { playerSample } from '../../../src/systems/statistics/census.js';
import { testContent } from '../../fixtures/content.js';
import {
  BREAD,
  buildingAt,
  CARPENTER,
  CARRIER,
  ctxOf,
  FOOD_SIMPLE,
  grassMap,
  HEADQUARTERS,
  KITCHEN,
  SAWMILL,
  settlerAt,
  WOOD,
} from '../economy/production/producer-supply/support.js';

const PLAYER = 1;
const MAP_WIDTH = 12;
const MAP_HEIGHT = 2;
const STOCKED_WOOD = 5;
/** The fixture's trade-less man and its unarmed soldier. */
const CIVILIAN = 6;
const SOLDIER = 31;
const TECHNOLOGIES = 4;
/** The fixture's food amulet, a misc slot's draught. */
const AMULET_FOOD = 23;
const KITCHEN_WOOD = 10;
/** Long enough for the kitchen to bake several loaves and its carrier to bank them as food. */
const BAKING_TICKS = 600;

function owned(sim: Simulation, e: Entity): Entity {
  sim.world.add(e, Owner, { player: PLAYER });
  return e;
}

function settlement(): Simulation {
  const sim = new Simulation({ seed: 3, content: testContent(), map: grassMap(MAP_WIDTH, MAP_HEIGHT) });
  owned(sim, buildingAt(sim, HEADQUARTERS, 1, 0, [[WOOD, STOCKED_WOOD]]));
  const mill = owned(sim, buildingAt(sim, SAWMILL, 5, 0));
  owned(sim, settlerAt(sim, 5, 0, CARPENTER, mill));
  const civilian = owned(sim, settlerAt(sim, 7, 0, CIVILIAN));
  ensureEquipment(sim.world, civilian);
  writeEquipSlot(sim.world, civilian, 'misc', 0, { goodType: AMULET_FOOD, degreeOfUse: ZERO });
  owned(sim, settlerAt(sim, 8, 0, SOLDIER));
  const child = owned(sim, settlerAt(sim, 9, 0, CIVILIAN));
  sim.world.add(child, Age, { ticks: 0, asOf: null, stage: 'baby' });
  const woman = owned(sim, settlerAt(sim, 10, 0, CIVILIAN));
  sim.world.add(woman, Female, { female: true });
  return sim;
}

describe('statistics sampling', () => {
  it('counts a seat by stage of life, sex, trade, building type, kit, stock and worn gear', () => {
    const sim = settlement();
    const sample = playerSample(sim.world, ctxOf(sim), PLAYER, TECHNOLOGIES);

    expect(sample.totals).toMatchObject({
      adults: 3,
      adultMen: 2,
      adultWomen: 1,
      idleAdults: 1,
      children: 1,
      soldiers: 1,
      buildings: 2,
      technologies: TECHNOLOGIES,
    });
    expect(sample.buildingTypes.get(SAWMILL)).toMatchObject({ standing: 1, staffed: 1 });
    expect(sample.soldierKits).toEqual(
      new Map([[soldierKitKey(undefined, undefined), { soldiers: 1, experience: 0 }]]),
    );
    expect(sample.stock).toEqual(new Map([[WOOD, STOCKED_WOOD]]));
    expect(sample.worn).toEqual(new Map([[AMULET_FOOD, 1]]));
  });

  it('takes one sample per interval, from the first interval on, and the same one for the same seed', () => {
    const sim = settlement();
    const twin = settlement();
    for (let step = 1; step <= 2 * HISTORY_SAMPLE_TICKS; step++) {
      if (step === HISTORY_SAMPLE_TICKS) expect(playerHistory(sim.world, PLAYER).ticks).toEqual([]);
      sim.step();
      twin.step();
    }

    const view = playerHistory(sim.world, PLAYER);
    expect(view.ticks).toEqual([HISTORY_SAMPLE_TICKS, 2 * HISTORY_SAMPLE_TICKS]);
    expect(view.totals.buildings).toEqual([2, 2]);
    expect(serializeSaveGame(exportSaveGame(twin))).toBe(serializeSaveGame(exportSaveGame(sim)));
  });

  it('takes the same sample after a save restored between two samples as without it', () => {
    const sim = settlement();
    const saveTick = HISTORY_SAMPLE_TICKS + HISTORY_SAMPLE_TICKS / 2;
    for (let step = 0; step < saveTick; step++) sim.step();
    const save = parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim))));
    const copy = restoreSimulation(save, { content: testContent(), map: grassMap(MAP_WIDTH, MAP_HEIGHT) });
    for (let step = saveTick; step < 2 * HISTORY_SAMPLE_TICKS; step++) {
      sim.step();
      copy.step();
    }

    expect(playerHistory(sim.world, PLAYER).ticks).toEqual([HISTORY_SAMPLE_TICKS, 2 * HISTORY_SAMPLE_TICKS]);
    expect(playerHistory(copy.world, PLAYER)).toEqual(playerHistory(sim.world, PLAYER));
    expect(copy.hashState()).toBe(sim.hashState());
  });

  it('counts a dish as the food it is banked and eaten as, so made less eaten is what is held', () => {
    const sim = new Simulation({ seed: 3, content: testContent(), map: grassMap(MAP_WIDTH, MAP_HEIGHT) });
    const kitchen = owned(sim, buildingAt(sim, KITCHEN, 0, 0, [[WOOD, KITCHEN_WOOD]]));
    const larder = owned(sim, buildingAt(sim, HEADQUARTERS, 3, 0));
    owned(sim, settlerAt(sim, 0, 0, CARPENTER, kitchen));
    const eater = owned(sim, settlerAt(sim, 3, 0, CARRIER, kitchen));
    for (let step = 0; step < BAKING_TICKS; step++) sim.step();
    expect(takeMealUnit(sim.world, ctxOf(sim), eater, larder, FOOD_SIMPLE)).toBe(true);

    const sample = playerSample(sim.world, ctxOf(sim), PLAYER, 0);
    const baked = sample.produced.get(FOOD_SIMPLE) ?? 0;
    expect(baked).toBeGreaterThan(MEAL_UNITS);
    expect(sample.consumed.get(FOOD_SIMPLE)).toBe(MEAL_UNITS);
    expect(sample.stock.get(FOOD_SIMPLE)).toBe(baked - MEAL_UNITS);
    expect([sample.produced, sample.consumed, sample.stock].some((goods) => goods.has(BREAD))).toBe(false);
    expect(sim.playerLedger(PLAYER).goodsProduced).toEqual(new Map([[FOOD_SIMPLE, baked]]));
  });
});
