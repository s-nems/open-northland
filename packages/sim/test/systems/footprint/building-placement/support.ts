import { typeHouse } from '../../../fixtures/buildings.js';

export { ctxOf } from '../../../fixtures/context.js';

import { grassCellMap as grassMap } from '../../../fixtures/terrain.js';

export { grassMap };

import { type ContentSet, footprintCellDx, parseContentSet } from '@open-northland/data';
import { Building } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation, type TerrainMap } from '../../../../src/index.js';
import type { TerrainGraph } from '../../../../src/nav/terrain/index.js';
import { houseFootprintOf } from '../../../../src/systems/footprint/geometry.js';
import {
  BUILDING_ZONE,
  EXCLUSION,
  eachBlockerCell,
  OBSTACLE,
  PALISADE_BODY,
} from '../../../../src/systems/footprint/placement/blockers.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { testContent } from '../../../fixtures/content.js';

/**
 * The building GROUND-FOOTPRINT mechanics - the original's free placement model:
 *  - a house places anywhere its footprint FITS (no grid fields): its reserved zone on walkable
 *    ground, clear of resource nodes, and zone-vs-zone clear of every existing house (two reserved
 *    rings may not overlap);
 *  - a standing house (from the grey foundation on) walk-blocks its body cells - paths route around;
 *  - a level-0 house reserves its whole family's space (the `reserved` zone is family-constant);
 *  - settlers interact with a footprinted house at its DOOR cell, not its anchor tile.
 * The footprint fixture mirrors the extracted `[GfxHouse]` shape (blocked ⊂ familyBody ⊂ reserved,
 * door outside the walls); synthetic footprint-less types keep the old behavior - also pinned here.
 *
 * ALL integer grid coordinates here (anchors, command payloads, footprint offsets) are HALF-CELL
 * NODE coords on the 2W×2H lattice - the original's logic grid, which the extracted
 * LogicWalkBlockArea/LogicBuildBlockArea offsets always addressed.
 */

export const GRASS = 0;
export const WATER = 1;
export const VIKING = 1;
export const WOODCUTTER = 1;
export const HQ = 1; // testContent headquarters - footprint-less
export const HUT = 10; // the footprinted fixture type added below
export const BIO_HUT = 99; // the same footprint with `logicbuildonbiopattern`

// A 2-node body at level 0 that grows to 3 nodes at the family max, with a one-node margin ring
// around the max body (the reserved zone) and a door on the west side, outside the walls.
export const HUT_FOOTPRINT = {
  blocked: [
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
  ],
  familyBody: [
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
    { dx: 1, dy: 1 }, // the max level's growth - reserved from level 0
  ],
  // familyBody + a 1-node margin: rows y=-1..2, x=-1..2 (16 nodes).
  reserved: [-1, 0, 1, 2].flatMap((dy) => [-1, 0, 1, 2].map((dx) => ({ dx, dy }))),
  door: { dx: -1, dy: 0 },
};

export function placementContent(): ContentSet {
  const base = testContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: [
        ...base.buildings,
        {
          typeId: HUT,
          id: 'hut',
          kind: 'workplace',
          workers: [{ jobType: WOODCUTTER, count: 1 }],
          stock: [
            { goodType: 1, capacity: 10, input: false },
            { goodType: 2, capacity: 10, input: false },
          ],
          recipes: [
            { inputs: [{ goodType: 1, amount: 1 }], outputs: [{ goodType: 2, amount: 1 }], ticks: 20 },
          ],
          footprint: HUT_FOOTPRINT,
        },
        {
          typeId: BIO_HUT,
          id: 'bio_hut',
          kind: 'workplace',
          buildOnBioPattern: true,
          workers: [{ jobType: WOODCUTTER, count: 1 }],
          stock: [],
          recipes: [],
          footprint: HUT_FOOTPRINT,
        },
      ],
    }),
  );
}

/** A W×H cell-resolution grass grid whose cells a test can overwrite before upsampling - each cell
 *  stamps its 2×2 half-cell block, so one water/margin CELL blocks four NODES. */
export function grassCells(
  width: number,
  height: number,
): { width: number; height: number; typeIds: number[] } {
  return { width, height, typeIds: new Array(width * height).fill(GRASS) };
}

export function mappedSim(map: TerrainMap = grassMap(16, 16)): Simulation {
  return new Simulation({ seed: 1, content: placementContent(), map });
}

/** The sim's terrain graph - every test here builds a mapped sim, so absence is a fixture bug. */
export function terrainOf(sim: Simulation): TerrainGraph {
  if (sim.terrain === undefined) throw new Error('mapped sim expected');
  return sim.terrain;
}

/** The `index`-th placed building entity in ascending-id order - throws when absent (a fixture bug). */
export function placedBuilding(sim: Simulation, index = 0): Entity {
  const e = [...sim.world.query(Building)].sort((a, b) => a - b)[index];
  if (e === undefined) throw new Error(`no building at index ${index}`);
  return e;
}

export function buildingsPlaced(sim: Simulation): number {
  return [...sim.world.query(Building)].length;
}

/**
 * The placement rule re-derived independently of the production code path: a direct
 * {@link eachBlockerCell} walk into sparse string-keyed sets, then the reserved/body probe. The shipped
 * rule reads a memoized dense `Uint8Array` mask instead, and its cache verifier re-stamps through that
 * same path - so this is the only oracle that can catch a wrong channel routing or wrong `y*width+x`
 * arithmetic inside it. String keys (not a numeric packing) so an off-map blocker cannot alias onto a
 * real node here either.
 */
export function referenceCanPlace(
  sim: Simulation,
  terrain: TerrainGraph,
  buildingType: number,
  x: number,
  y: number,
): boolean {
  const footprint = houseFootprintOf(sim.content, typeHouse(sim.content, buildingType));
  const building = sim.content.buildings.find((b) => b.typeId === buildingType);
  if (footprint === undefined) {
    return (
      building?.buildOnBioPattern !== true ||
      (terrain.inBounds(x, y) && terrain.isPlantable(terrain.nodeAt(x, y)))
    );
  }
  const obstacles = new Set<string>();
  const exclusions = new Set<string>();
  eachBlockerCell(sim.world, sim.content, (bx, by, channel) => {
    if (channel === OBSTACLE || channel === BUILDING_ZONE) obstacles.add(`${bx},${by}`);
    else if (channel === EXCLUSION || channel === PALISADE_BODY) exclusions.add(`${bx},${by}`);
  });
  for (const c of footprint.reserved) {
    const cx = x + footprintCellDx(y, c);
    const cy = y + c.dy;
    if (!terrain.inBounds(cx, cy)) return false;
    if (!terrain.isBuildable(terrain.nodeAt(cx, cy))) return false;
    if (obstacles.has(`${cx},${cy}`)) return false;
  }
  for (const c of footprint.familyBody) {
    if (exclusions.has(`${x + footprintCellDx(y, c)},${y + c.dy}`)) return false;
  }
  if (building?.buildOnBioPattern === true) {
    for (const c of footprint.blocked) {
      const cx = x + footprintCellDx(y, c);
      const cy = y + c.dy;
      if (!terrain.inBounds(cx, cy) || !terrain.isPlantable(terrain.nodeAt(cx, cy))) return false;
    }
  }
  return true;
}
