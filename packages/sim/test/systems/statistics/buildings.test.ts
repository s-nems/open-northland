import { describe, expect, it } from 'vitest';
import { OUTPUT_WINDOW_MINUTES, Owner, playerLedger } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { playerBuildings } from '../../../src/systems/statistics/buildings.js';
import { testContent } from '../../fixtures/content.js';
import {
  BREAD,
  buildingAt,
  CARPENTER,
  ctxOf,
  grassMap,
  KITCHEN,
  SAWMILL,
  settlerAt,
  siteAt,
  WOOD,
} from '../economy/production/producer-supply/support.js';
import { utilityContent, WATER, WELL } from '../economy/production/utility-content.js';

const PLAYER = 1;
const MAP_WIDTH = 24;
const MAP_HEIGHT = 2;
const KITCHEN_WOOD = 10;
/** Long enough for the kitchen to bake several loaves off its own wood. */
const BAKING_TICKS = 600;
/** A few game seconds of a self-filling well's refill. */
const REFILL_TICKS = 60;

function owned(sim: Simulation, e: Entity): Entity {
  sim.world.add(e, Owner, { player: PLAYER });
  return e;
}

function newSim(): Simulation {
  return new Simulation({ seed: 3, content: testContent(), map: grassMap(MAP_WIDTH, MAP_HEIGHT) });
}

function reportOf(sim: Simulation, e: Entity) {
  const report = playerBuildings(sim.world, ctxOf(sim), PLAYER, sim.tick).buildings.find(
    (b) => b.entity === e,
  );
  if (report === undefined) throw new Error(`no report of building ${e}`);
  return report;
}

describe('a seat’s buildings', () => {
  it('lists every building with its stage, staffing, idle hint and what it produced', () => {
    const sim = newSim();
    const kitchen = owned(sim, buildingAt(sim, KITCHEN, 1, 0, [[WOOD, KITCHEN_WOOD]]));
    owned(sim, settlerAt(sim, 1, 0, CARPENTER, kitchen));
    const idleMill = owned(sim, buildingAt(sim, SAWMILL, 5, 0));
    const site = owned(sim, siteAt(sim, SAWMILL, 9, 0));
    expect(reportOf(sim, site)).toMatchObject({ stage: 'site', finishedTick: null, idle: null, output: [] });
    sim.run(BAKING_TICKS);

    const view = playerBuildings(sim.world, ctxOf(sim), PLAYER, sim.tick);
    expect(view.buildings.map((b) => b.entity)).toEqual([kitchen, idleMill, site]);
    expect(view.windows.map((w) => w.minutes)).toEqual([...OUTPUT_WINDOW_MINUTES]);

    const loaves = playerLedger(sim.world, PLAYER).goodsProduced.get(BREAD) ?? 0;
    expect(loaves).toBeGreaterThan(0);
    expect(reportOf(sim, kitchen)).toMatchObject({
      buildingType: KITCHEN,
      stage: 'standing',
      finishedTick: 0,
      standingSince: 0,
      refills: false,
      staffed: 1,
      home: false,
      // No store takes bread, so the kitchen stops at a full shelf.
      idle: 'outputFull',
      output: [{ goodType: BREAD, total: loaves, recent: OUTPUT_WINDOW_MINUTES.map(() => loaves) }],
    });
    expect(reportOf(sim, idleMill)).toMatchObject({
      stage: 'standing',
      staffed: 0,
      idle: 'unstaffed',
      output: [],
    });
    // The fixture's sawmill takes no materials, so its site finished during the run.
    expect(reportOf(sim, site).stage).toBe('standing');
    expect(reportOf(sim, site).finishedTick).toBeGreaterThan(0);
  });

  it('counts a self-filling house’s refill and calls it no unstaffed workplace', () => {
    const sim = new Simulation({ seed: 3, content: utilityContent(), map: grassMap(MAP_WIDTH, MAP_HEIGHT) });
    const well = owned(sim, buildingAt(sim, WELL, 1, 0));
    sim.run(REFILL_TICKS);

    const report = reportOf(sim, well);
    expect(report).toMatchObject({ staffed: 0, idle: null, refills: true });
    expect(report.posts).toBeGreaterThan(0);
    expect(report.output.map((good) => good.goodType)).toEqual([WATER]);
  });
});
