import { describe, expect, it } from 'vitest';
import {
  Felling,
  markBuildingUpgraded,
  OUTPUT_BUCKET_TICKS,
  OUTPUT_WINDOW_MINUTES,
  Owner,
  Position,
  playerLedger,
  Resource,
  recordBuildingOutput,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, Simulation } from '../../../src/index.js';
import { anchorOnlyFootprint, stampResourceFootprintData } from '../../../src/systems/index.js';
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
/** The fixture collector, who fells trees and mines stone. */
const COLLECTOR = 7;
const WOOD_HARVEST = 24;
const TREE_WOOD = 4;
/** Long enough for the posted collector to walk to the tree and fell it. */
const FELLING_TICKS = 600;
/** Loaves a kitchen made before and after its upgrade, and the output bucket the upgrade finished in. */
const EARLIER_TIER_LOAVES = 5;
const NEW_TIER_LOAVES = 2;
const UPGRADE_BUCKET = 4;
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

  it('credits the units a posted gatherer fells to his workplace', () => {
    const sim = newSim();
    const mill = owned(sim, buildingAt(sim, SAWMILL, 1, 0));
    owned(sim, settlerAt(sim, 6, 0, COLLECTOR, mill));
    const tree = sim.world.create();
    sim.world.add(tree, Position, { x: fx.fromInt(10), y: fx.fromInt(0) });
    sim.world.add(tree, Resource, { goodType: WOOD, remaining: TREE_WOOD, harvestAtomic: WOOD_HARVEST });
    stampResourceFootprintData(sim.world, tree, anchorOnlyFootprint());
    sim.world.add(tree, Felling, { chops: 0 });
    sim.run(FELLING_TICKS);

    const felled = playerLedger(sim.world, PLAYER).goodsProduced.get(WOOD) ?? 0;
    expect(felled).toBeGreaterThan(0);
    expect(reportOf(sim, mill).output).toEqual([
      {
        goodType: WOOD,
        total: felled,
        recent: OUTPUT_WINDOW_MINUTES.map(() => felled),
        recentSinceStanding: OUTPUT_WINDOW_MINUTES.map(() => felled),
        totalSinceStanding: felled,
      },
    ]);
  });

  it('reads an upgraded building’s output since it stood again apart from its earlier tier’s', () => {
    const sim = newSim();
    const kitchen = owned(sim, buildingAt(sim, KITCHEN, 1, 0));
    const now = OUTPUT_BUCKET_TICKS * UPGRADE_BUCKET * 2;
    const upgradedAt = OUTPUT_BUCKET_TICKS * UPGRADE_BUCKET;
    recordBuildingOutput(sim.world, kitchen, 1, BREAD, EARLIER_TIER_LOAVES);
    markBuildingUpgraded(sim.world, kitchen, upgradedAt);
    recordBuildingOutput(sim.world, kitchen, upgradedAt + OUTPUT_BUCKET_TICKS, BREAD, NEW_TIER_LOAVES);
    recordBuildingOutput(sim.world, kitchen, now, BREAD, 1);

    const view = playerBuildings(sim.world, ctxOf(sim), PLAYER, now);
    const report = view.buildings.find((b) => b.entity === kitchen);
    expect(report).toMatchObject({ finishedTick: 0, standingSince: upgradedAt });
    const [bread] = report?.output ?? [];
    expect(bread?.total).toBe(EARLIER_TIER_LOAVES + NEW_TIER_LOAVES + 1);
    expect(bread?.totalSinceStanding).toBe(NEW_TIER_LOAVES + 1);
    // A window starting after the upgrade holds its own buckets; one starting by it, the new tier whole.
    expect(bread?.recentSinceStanding).toEqual(
      view.windows.map((window, at) =>
        window.fromTick > upgradedAt ? bread?.recent[at] : NEW_TIER_LOAVES + 1,
      ),
    );
    expect(bread?.recentSinceStanding[0]).toBe(1);
  });
});
