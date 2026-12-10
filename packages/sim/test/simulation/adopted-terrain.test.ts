import { describe, expect, it } from 'vitest';
import { type Command, Simulation, type TerrainGraph, type TerrainMap } from '../../src/index.js';
import type { NodeId } from '../../src/nav/terrain/index.js';
import { roadNodes, seedMapRoads } from '../../src/systems/roads/index.js';
import { placing } from '../fixtures/buildings.js';
import { testContent } from '../fixtures/content.js';
import { grassNodeMap } from '../fixtures/terrain.js';

/** The content the tests' houses resolve in: the one each simulation here runs. */
const content = testContent();

const HEADQUARTERS = 1;
const WOODCUTTER = 1;
const VIKING = 1;
const MAP_WIDTH = 24;
const MAP_HEIGHT = 12;
const RUN_TICKS = 120;
/** A street along one row, as a map paints one. */
const STREET_ROW = 6;
const STREET = Array.from({ length: 10 }, (_, i) => STREET_ROW * MAP_WIDTH + 4 + i);
/** Another world's street, which the graph mirrored before it was taken over. */
const OTHER_STREET = Array.from({ length: 14 }, (_, i) => 2 * MAP_WIDTH + 2 + i);

const SETUP = new Map<number, Command[]>([
  [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
  [2, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
  [3, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 9, y: 4, tribe: VIKING }]],
]);

/** A world on `map` with a painted `street`, run for {@link RUN_TICKS} under {@link SETUP}. */
function runWorld(map: TerrainMap, street: readonly number[], terrain?: TerrainGraph): Simulation {
  const sim = new Simulation({
    seed: 7,
    content: testContent(),
    map,
    ...(terrain === undefined ? {} : { terrain }),
  });
  if (sim.terrain === undefined) throw new Error('a mapped simulation has a terrain graph');
  seedMapRoads(sim.world, sim.terrain, street);
  for (let tick = 1; tick <= RUN_TICKS; tick++) {
    for (const command of SETUP.get(tick) ?? []) sim.enqueueSetup(command);
    sim.step();
  }
  return sim;
}

describe('a simulation on a terrain graph taken over from another', () => {
  it('runs as one that built its own graph, after two worlds with other roads used it', () => {
    const map = grassNodeMap(MAP_WIDTH, MAP_HEIGHT);
    const fresh = runWorld(map, STREET);
    const first = runWorld(map, OTHER_STREET);
    const second = runWorld(map, [...OTHER_STREET, ...STREET], first.terrain);
    const adopted = runWorld(map, STREET, second.terrain);

    expect(adopted.terrain).toBe(first.terrain);
    expect(adopted.hashState()).toBe(fresh.hashState());
    expect(adopted.snapshot()).toEqual(fresh.snapshot());
    const terrain = adopted.terrain as TerrainGraph;
    expect([...roadNodes(adopted.world)].sort((a, b) => a - b)).toEqual(STREET);
    for (const node of OTHER_STREET) expect(terrain.isRoad(node as NodeId)).toBe(false);
    for (const node of STREET) expect(terrain.isRoad(node as NodeId)).toBe(true);
  });

  it('reads the roads it lays as the world before laid them, and as one that built its own graph', () => {
    const map = grassNodeMap(MAP_WIDTH, MAP_HEIGHT);
    const fresh = runWorld(map, STREET);
    const first = runWorld(map, STREET);
    const adopted = runWorld(map, STREET, first.terrain);

    expect(adopted.hashState()).toBe(fresh.hashState());
    const own = fresh.terrain as TerrainGraph;
    const taken = adopted.terrain as TerrainGraph;
    for (let node = 0 as NodeId; node < own.nodeCount; node++) {
      expect(taken.roadDistanceAt(node)).toBe(own.roadDistanceAt(node));
      expect(taken.roadNetworkNear(node)).toBe(own.roadNetworkNear(node));
    }
  });

  it('holds no road of the world it came from before the new world lays its own', () => {
    const map = grassNodeMap(MAP_WIDTH, MAP_HEIGHT);
    const before = runWorld(map, OTHER_STREET);
    const taken = new Simulation({
      seed: 7,
      content: testContent(),
      map,
      ...(before.terrain === undefined ? {} : { terrain: before.terrain }),
    });
    expect(OTHER_STREET.filter((node) => taken.terrain?.isRoad(node as NodeId))).toEqual([]);
  });

  it('refuses a graph of another map size', () => {
    const other = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(8, 8) });
    expect(
      () =>
        new Simulation({
          seed: 1,
          content: testContent(),
          map: grassNodeMap(MAP_WIDTH, MAP_HEIGHT),
          ...(other.terrain === undefined ? {} : { terrain: other.terrain }),
        }),
    ).toThrow(/adopted for a 24x12 map/);
  });
});
