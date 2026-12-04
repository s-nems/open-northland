import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { type ScriptLandscapeType, Simulation, type TerrainMap } from '../../../src/index.js';
import { walkBodyOf } from '../../../src/systems/footprint/building-blocked-cache.js';
import { houseFootprintOf } from '../../../src/systems/footprint/geometry.js';
import { vehicleClearance } from '../../../src/systems/footprint/vehicle-clearance.js';
import { placing } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import { mappedSim, terrainOf, VIKING } from './building-placement/support.js';

// A wall placement or a nearby building passage must refresh the local clearance classes.

const WALL_GFX = 691;
const WALL: ScriptLandscapeType = {
  typeId: WALL_GFX,
  walk: [{ dx: 0, dy: 0 }],
  build: [{ dx: 0, dy: 0 }],
  groups: [],
  wall: { maxHitpoints: 100, repairPerStrike: 1, construction: [{ goodType: 1, amount: 1 }] },
};
const MAP_NODES = 48;
/** Two single-node walls one half-row apart on the slant. */
const JOINT: readonly (readonly [number, number])[] = [
  [20, 20],
  [19, 21],
];

describe('vehicleClearance - adjacent walls', () => {
  it.each([
    ['first', JOINT],
    ['second', [...JOINT].reverse()],
  ])('re-derives the classes when either wall is placed %s', (_name, order) => {
    const map: TerrainMap = {
      ...grassNodeMap(MAP_NODES, MAP_NODES),
      landscapes: { types: [WALL], placements: [] },
    };
    const sim = mappedSim(map);
    const terrain = terrainOf(sim);
    const wallAt = ([x, y]: readonly [number, number]): void => {
      sim.enqueueSetup({
        kind: 'placePalisade',
        gfxIndex: WALL_GFX,
        x,
        y,
        tribe: VIKING,
        underConstruction: false,
      });
      sim.step();
    };
    const [first, second] = order;
    if (first === undefined || second === undefined) throw new Error('joint fixture lost a wall');
    wallAt(first);
    vehicleClearance(sim.world, ctxOf(sim), terrain); // the memo now holds the field before the joint
    wallAt(second);
    vehicleClearance(sim.world, ctxOf(sim), terrain);
    expect(sim.world.verifyCaches().filter((m) => m.includes('vehicleClearance'))).toEqual([]);
  });
});

/** A square building whose door sits at its centre, so its passage runs several nodes to open ground. */
const DEEP_HALL = 77;
const DEEP_HALL_HALF_SPAN = 3;
const DEEP_HALL_BODY = Array.from({ length: 2 * DEEP_HALL_HALF_SPAN + 1 }, (_, row) =>
  Array.from({ length: 2 * DEEP_HALL_HALF_SPAN + 1 }, (_, col) => ({
    dx: col - DEEP_HALL_HALF_SPAN,
    dy: row - DEEP_HALL_HALF_SPAN,
  })),
).flat();
/** Its anchor: the passage extends several nodes beyond the door. */
const DEEP_HALL_ANCHOR = { x: 20, y: 24 };
/** Wide enough that a change this size takes the local recompute rather than a whole-map pass. */
const LOCAL_RECOMPUTE_MAP_NODES = 160;

describe('vehicleClearance - a door passage beside a wall joint', () => {
  it('re-derives the classes around a new passage beside the walls', () => {
    const base = testContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        buildings: [
          ...base.buildings,
          {
            typeId: DEEP_HALL,
            id: 'deep_hall',
            kind: 'workplace',
            workers: [],
            stock: [],
            recipes: [],
            footprint: {
              blocked: DEEP_HALL_BODY,
              familyBody: DEEP_HALL_BODY,
              reserved: DEEP_HALL_BODY,
              door: { dx: 0, dy: 0 },
            },
          },
        ],
      }),
    );
    const map: TerrainMap = {
      ...grassNodeMap(LOCAL_RECOMPUTE_MAP_NODES, LOCAL_RECOMPUTE_MAP_NODES),
      landscapes: { types: [WALL], placements: [] },
    };
    const sim = new Simulation({ seed: 1, content, map });
    const terrain = terrainOf(sim);
    for (const [x, y] of JOINT) {
      sim.enqueueSetup({
        kind: 'placePalisade',
        gfxIndex: WALL_GFX,
        x,
        y,
        tribe: VIKING,
        underConstruction: false,
      });
      sim.step();
    }
    vehicleClearance(sim.world, ctxOf(sim), terrain);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, DEEP_HALL, VIKING),
      x: DEEP_HALL_ANCHOR.x,
      y: DEEP_HALL_ANCHOR.y,
      force: true,
    });
    sim.step();
    vehicleClearance(sim.world, ctxOf(sim), terrain);

    const footprint = houseFootprintOf(sim.content, placing(sim.content, DEEP_HALL, VIKING));
    if (footprint === undefined) throw new Error('deep hall fixture lost its footprint');
    const { passage } = walkBodyOf(terrain, footprint, DEEP_HALL_ANCHOR.x, DEEP_HALL_ANCHOR.y);
    expect(passage.length).toBeGreaterThan(1);
    expect(sim.world.verifyCaches().filter((m) => m.includes('vehicleClearance'))).toEqual([]);
  });
});
