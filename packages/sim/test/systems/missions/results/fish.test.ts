import { GROUND_LAND, GROUND_WATER, MAX_FISH_SWARMS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { FishSwarm, Position } from '../../../../src/components/index.js';
import { nodeOfPosition, Simulation } from '../../../../src/index.js';
import { latticeDistanceBounds } from '../../../../src/nav/halfcell.js';
import type { TerrainGraph } from '../../../../src/nav/terrain/index.js';
import { addFishSwarms, MAX_FISH_PER_SWARM, takeFishNear } from '../../../../src/systems/economy/fish.js';
import type { MissionResultOp } from '../../../../src/systems/missions/index.js';
import type { MissionPass } from '../../../../src/systems/missions/pass.js';
import { executeResult } from '../../../../src/systems/missions/results/index.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { waterColumnMap } from '../../../fixtures/terrain.js';

/** Cells of the fixture map, and the cell column of its water. */
const CELLS = 8;
const WATER_COLUMN = 3;
const WATER_TYPE = 1;
/** An area round a water node wide enough to take the land of both banks too. */
const RANGE = 3;
/** One full swarm and a part of another. */
const FISH = MAX_FISH_PER_SWARM + 15;

/** A world split by a water column, and a node of that water. */
function waterWorld(): {
  readonly sim: Simulation;
  readonly terrain: TerrainGraph;
  readonly water: { hx: number; hy: number };
} {
  const cells = waterColumnMap(CELLS, CELLS, WATER_COLUMN);
  const map = {
    ...cells,
    groundKinds: cells.typeIds.map((typeId) => (typeId === WATER_TYPE ? GROUND_WATER : GROUND_LAND)),
  };
  const sim = new Simulation({ seed: 1, content: testContent(), map });
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('test needs terrain');
  // A node of the middle row with water above it, so the area holds water on both rows.
  const hy = CELLS;
  for (let hx = 0; hx < terrain.width; hx++) {
    if (terrain.isWater(terrain.nodeAt(hx, hy)) && terrain.isWater(terrain.nodeAt(hx, hy - 1)))
      return { sim, terrain, water: { hx, hy } };
  }
  throw new Error('the fixture has no water');
}

function run(sim: Simulation, op: MissionResultOp): void {
  const pass: MissionPass = {
    world: sim.world,
    ctx: ctxOf(sim),
    script: { missions: [] },
    records: [],
    counters: [],
    movedPlaces: [],
    clock: 0,
    report: () => {},
    reportFailed: () => {},
    checking: new Set(),
    halted: false,
  };
  executeResult(pass, 0, op);
}

const swarms = (sim: Simulation) =>
  [...sim.world.query(FishSwarm, Position)].map((e) => {
    const at = sim.world.get(e, Position);
    return { node: nodeOfPosition(at.x, at.y), count: sim.world.get(e, FishSwarm).count };
  });

describe('spawnFish and removeFishInArea', () => {
  it('lay fishable swarms on the water of the area alone, nearest first, and fish them out', () => {
    const { sim, terrain, water } = waterWorld();
    run(sim, { opcode: 'AddFishInArea', point: water, range: RANGE, amount: FISH });
    const laid = swarms(sim);
    expect(laid.map(({ count }) => count)).toEqual([MAX_FISH_PER_SWARM, FISH - MAX_FISH_PER_SWARM]);
    expect(laid[0]?.node).toEqual(water);
    for (const { node } of laid) expect(terrain.isWater(terrain.nodeAt(node.hx, node.hy))).toBe(true);

    // A fisher's catch reads them as any swarm of the terrain's.
    const at = terrain.nodeAt(water.hx, water.hy);
    const continent = terrain.waterContinents?.[at] ?? terrain.componentOf(at);
    expect(takeFishNear(sim.world, terrain, at, continent)).not.toBeNull();
    expect(swarms(sim)[0]?.count).toBe(MAX_FISH_PER_SWARM - 1);

    // A second line fills the swarms there before it lays another.
    run(sim, { opcode: 'AddFishInArea', point: water, range: RANGE, amount: 1 });
    expect(swarms(sim).map(({ count }) => count)).toEqual([MAX_FISH_PER_SWARM, FISH - MAX_FISH_PER_SWARM]);

    run(sim, { opcode: 'RemoveFishInArea', point: water, range: RANGE });
    expect(swarms(sim).map(({ count }) => count)).toEqual([0, 0]);
    expect(takeFishNear(sim.world, terrain, at, continent)).toBeNull();
  });

  it('lays nothing on an area of land alone', () => {
    const { sim } = waterWorld();
    run(sim, { opcode: 'AddFishInArea', point: { hx: 0, hy: 0 }, range: 1, amount: FISH });
    expect(swarms(sim)).toEqual([]);
  });

  it('lays no swarm past the most a world holds', () => {
    const { sim, terrain, water } = waterWorld();
    // A world one swarm short of full, its swarms far from the area.
    const elsewhere = { hx: 0, hy: 0, count: 1 };
    addFishSwarms(
      sim.world,
      terrain,
      Array.from({ length: MAX_FISH_SWARMS - 1 }, () => elsewhere),
    );
    run(sim, { opcode: 'AddFishInArea', point: water, range: 0, amount: FISH });
    expect(sim.world.count(FishSwarm)).toBe(MAX_FISH_SWARMS);
    run(sim, { opcode: 'AddFishInArea', point: water, range: RANGE, amount: FISH });
    expect(sim.world.count(FishSwarm)).toBe(MAX_FISH_SWARMS);
  });

  it('walks only the rings that cross the map for a point far off it', () => {
    const { sim, terrain } = waterWorld();
    // A walk of every ring from the point itself would take minutes at this distance.
    const farOff = { hx: 100_000, hy: CELLS };
    const { nearest } = latticeDistanceBounds(farOff, terrain.width, terrain.height);
    run(sim, { opcode: 'AddFishInArea', point: farOff, range: nearest - 1, amount: FISH });
    expect(swarms(sim)).toEqual([]);

    run(sim, { opcode: 'AddFishInArea', point: farOff, range: Number.MAX_SAFE_INTEGER, amount: FISH });
    const laid = swarms(sim);
    expect(laid.map(({ count }) => count)).toEqual([MAX_FISH_PER_SWARM, FISH - MAX_FISH_PER_SWARM]);
    for (const { node } of laid) expect(terrain.isWater(terrain.nodeAt(node.hx, node.hy))).toBe(true);
  });
});
