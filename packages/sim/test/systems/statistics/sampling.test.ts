import { describe, expect, it } from 'vitest';
import { Age, HISTORY_SAMPLE_TICKS, Owner, soldierKitKey } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  parseSaveGame,
  playerHistory,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../../src/index.js';
import { playerSample } from '../../../src/systems/statistics/census.js';
import { testContent } from '../../fixtures/content.js';
import {
  buildingAt,
  CARPENTER,
  ctxOf,
  grassMap,
  HEADQUARTERS,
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

function owned(sim: Simulation, e: Entity): Entity {
  sim.world.add(e, Owner, { player: PLAYER });
  return e;
}

function settlement(): Simulation {
  const sim = new Simulation({ seed: 3, content: testContent(), map: grassMap(MAP_WIDTH, MAP_HEIGHT) });
  owned(sim, buildingAt(sim, HEADQUARTERS, 1, 0, [[WOOD, STOCKED_WOOD]]));
  const mill = owned(sim, buildingAt(sim, SAWMILL, 5, 0));
  owned(sim, settlerAt(sim, 5, 0, CARPENTER, mill));
  owned(sim, settlerAt(sim, 7, 0, CIVILIAN));
  owned(sim, settlerAt(sim, 8, 0, SOLDIER));
  const child = owned(sim, settlerAt(sim, 9, 0, CIVILIAN));
  sim.world.add(child, Age, { ticks: 0, asOf: null, stage: 'baby' });
  return sim;
}

describe('statistics sampling', () => {
  it('counts a seat by stage of life, trade, building type, kit and stock', () => {
    const sim = settlement();
    const sample = playerSample(sim.world, ctxOf(sim), PLAYER, TECHNOLOGIES);

    expect(sample.totals).toMatchObject({
      adults: 2,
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

  it('survives a save and keeps sampling after the load', () => {
    const sim = settlement();
    for (let step = 0; step < HISTORY_SAMPLE_TICKS; step++) sim.step();
    const save = parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim))));
    const copy = restoreSimulation(save, { content: testContent(), map: grassMap(MAP_WIDTH, MAP_HEIGHT) });

    expect(playerHistory(copy.world, PLAYER)).toEqual(playerHistory(sim.world, PLAYER));
    expect(copy.hashState()).toBe(sim.hashState());
    for (let step = 0; step < HISTORY_SAMPLE_TICKS; step++) copy.step();
    expect(playerHistory(copy.world, PLAYER).ticks).toEqual([HISTORY_SAMPLE_TICKS, 2 * HISTORY_SAMPLE_TICKS]);
  });
});
