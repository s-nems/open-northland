import { type FootprintCell, footprintCellDx } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Position, Signpost } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { halfCellMapFromCells, type Simulation } from '../../../src/index.js';
import { nodeOfPosition } from '../../../src/nav/halfcell.js';
import { canPlaceBuilding, createSignpost, signpostNetwork } from '../../../src/systems/index.js';
import { lookBuiltBy, placing, typeHouse } from '../../fixtures/buildings.js';
import {
  buildingsPlaced,
  ctxOf,
  GRASS,
  grassMap,
  HUT,
  HUT_FOOTPRINT,
  mappedSim,
  terrainOf,
  VIKING,
  WATER,
} from '../footprint/building-placement/support.js';

/**
 * A building may be placed over any player's signposts: the placement pushes each post from under the
 * walls into the building's margin and re-links it there.
 */

const P0 = 0;
const P1 = 1;
const ANCHOR = { x: 10, y: 10 };
/** Far enough east to sit outside the spacing, close enough to link to a post at the anchor. */
const NEIGHBOUR = { x: 28, y: 10 };
/** The grass cells around {@link ANCHOR}'s reserved zone, nodes 8..13 on both axes; water elsewhere. */
const ISLAND_CELLS = { min: 4, max: 6 };
const ISLAND_MAP_CELLS = 12;
const NODES_PER_CELL = 2;
/** The side of the default grass map of {@link mappedSim}, in cells. */
const MAP_CELLS = 16;

const HUT_WALLS_AND_DOOR: readonly FootprintCell[] = [...HUT_FOOTPRINT.familyBody, HUT_FOOTPRINT.door];

function post(sim: Simulation, x: number, y: number, player: number): Entity {
  const terrain = terrainOf(sim);
  return createSignpost(sim.world, terrain, terrain.nodeAt(x, y), player);
}

function nodeOf(sim: Simulation, e: Entity): { x: number; y: number } {
  const p = sim.world.get(e, Position);
  const { hx, hy } = nodeOfPosition(p.x, p.y);
  return { x: hx, y: hy };
}

/** Whether `at` is one of `cells` of a hut anchored at `anchor`. */
function inHutCells(cells: readonly FootprintCell[], at: { x: number; y: number }, anchor = ANCHOR): boolean {
  return cells.some((c) => anchor.x + footprintCellDx(anchor.y, c) === at.x && anchor.y + c.dy === at.y);
}

/** Read every signpost-keyed cache, then prove each matches a fresh derivation: a verifier only checks a
 *  cache that has caught up with the world. */
function expectCachesExact(sim: Simulation): void {
  sim.placementProbe(lookBuiltBy(sim.content, HUT, VIKING).id, { player: P0 })?.canPlace(ANCHOR.x, ANCHOR.y);
  sim.signpostProbe(P0)?.canPlace(ANCHOR.x, ANCHOR.y);
  signpostNetwork(sim.world);
  expect(sim.world.verifyCaches()).toEqual([]);
}

function placeHut(sim: Simulation, owner: number, at = ANCHOR): void {
  sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, HUT, VIKING), x: at.x, y: at.y, owner });
  sim.step();
}

function islandSim(): Simulation {
  const typeIds: number[] = [];
  for (let r = 0; r < ISLAND_MAP_CELLS; r++) {
    for (let c = 0; c < ISLAND_MAP_CELLS; c++) {
      const land = [c, r].every((v) => v >= ISLAND_CELLS.min && v <= ISLAND_CELLS.max);
      typeIds.push(land ? GRASS : WATER);
    }
  }
  return mappedSim(halfCellMapFromCells({ width: ISLAND_MAP_CELLS, height: ISLAND_MAP_CELLS, typeIds }));
}

describe('building over signposts', () => {
  it('lets every placer cover a post', () => {
    const sim = mappedSim();
    post(sim, ANCHOR.x, ANCHOR.y, P0);
    post(sim, NEIGHBOUR.x, NEIGHBOUR.y, P1); // the rival's own post, whose build reach covers the anchor

    expect(
      sim
        .placementProbe(lookBuiltBy(sim.content, HUT, VIKING).id, { player: P0 })
        ?.canPlace(ANCHOR.x, ANCHOR.y),
    ).toBe(true);
    expect(
      sim
        .placementProbe(lookBuiltBy(sim.content, HUT, VIKING).id, { player: P1 })
        ?.canPlace(ANCHOR.x, ANCHOR.y),
    ).toBe(true);
    expect(
      canPlaceBuilding(
        sim.world,
        ctxOf(sim),
        terrainOf(sim),
        typeHouse(sim.content, HUT),
        ANCHOR.x,
        ANCHOR.y,
      ),
    ).toBe(true);
  });

  it("pushes a rival's post aside and keeps it in the rival's network", () => {
    const sim = mappedSim();
    const rival = post(sim, ANCHOR.x, ANCHOR.y, P1);
    placeHut(sim, P0);

    expect(buildingsPlaced(sim)).toBe(1);
    const moved = nodeOf(sim, rival);
    expect(inHutCells(HUT_WALLS_AND_DOOR, moved)).toBe(false);
    const sites = signpostNetwork(sim.world).get(P1) ?? [];
    expect(sites.find((s) => s.entity === rival)).toMatchObject({ hx: moved.x, hy: moved.y });
    expectCachesExact(sim);
  });

  it('pushes an own post from under the walls into the margin and re-links it', () => {
    const sim = mappedSim();
    const covered = post(sim, ANCHOR.x + 1, ANCHOR.y, P0);
    const neighbour = post(sim, NEIGHBOUR.x, NEIGHBOUR.y, P0);
    expect(sim.world.get(neighbour, Signpost).links).toEqual([covered]);

    placeHut(sim, P0);

    expect(buildingsPlaced(sim)).toBe(1);
    const moved = nodeOf(sim, covered);
    expect(inHutCells(HUT_WALLS_AND_DOOR, moved)).toBe(false);
    expect(inHutCells(HUT_FOOTPRINT.reserved, moved)).toBe(true); // one step off the walls, no further
    expect(sim.world.get(covered, Signpost).links).toEqual([neighbour]);
    expect(sim.world.get(neighbour, Signpost).links).toEqual([covered]);
    const sites = signpostNetwork(sim.world).get(P0) ?? [];
    expect(sites.find((s) => s.entity === covered)).toMatchObject({ hx: moved.x, hy: moved.y });
    expectCachesExact(sim);
  });

  it('pushes no post onto a bridge deck', () => {
    const open = mappedSim();
    const onOpenGround = post(open, ANCHOR.x, ANCHOR.y, P0);
    placeHut(open, P0);
    const deck = nodeOf(open, onOpenGround);

    const noRoadsOrWalls = new Uint8Array(terrainOf(open).nodeCount);
    noRoadsOrWalls[terrainOf(open).nodeAt(deck.x, deck.y)] = 1;
    const bridged = mappedSim({ ...grassMap(MAP_CELLS, MAP_CELLS), noRoadsOrWalls });
    const beside = post(bridged, ANCHOR.x, ANCHOR.y, P0);
    placeHut(bridged, P0);

    expect(bridged.world.isAlive(beside)).toBe(true);
    expect(nodeOf(bridged, beside)).not.toEqual(deck);
  });

  it('moves a post off the door and several posts to distinct nodes', () => {
    const sim = mappedSim();
    const door = { x: ANCHOR.x + HUT_FOOTPRINT.door.dx, y: ANCHOR.y + HUT_FOOTPRINT.door.dy };
    const posts = [
      post(sim, door.x, door.y, P0),
      ...HUT_FOOTPRINT.familyBody.map((c) => post(sim, ANCHOR.x + c.dx, ANCHOR.y + c.dy, P0)),
    ];

    placeHut(sim, P0);

    const landed = posts.map((e) => nodeOf(sim, e));
    for (const at of landed) expect(inHutCells(HUT_WALLS_AND_DOOR, at)).toBe(false);
    expect(new Set(landed.map((at) => `${at.x},${at.y}`)).size).toBe(posts.length);
    expectCachesExact(sim);
  });

  it('stands the pushed post south of the entire family body', () => {
    const sim = mappedSim();
    const covered = post(sim, ANCHOR.x, ANCHOR.y, P0);

    placeHut(sim, P0);

    const moved = nodeOf(sim, covered);
    expect(moved.y).toBeGreaterThan(ANCHOR.y + Math.max(...HUT_FOOTPRINT.familyBody.map((c) => c.dy)));
    expect(inHutCells(HUT_WALLS_AND_DOOR, moved)).toBe(false);
  });

  it('takes the post down when only the door is left free on its ground', () => {
    const sim = islandSim();
    const terrain = terrainOf(sim);
    const covered = post(sim, ANCHOR.x, ANCHOR.y, P0);
    // Own posts on every other island node outside the walls and the door.
    const lo = ISLAND_CELLS.min * NODES_PER_CELL;
    const hi = (ISLAND_CELLS.max + 1) * NODES_PER_CELL - 1;
    for (let y = lo; y <= hi; y++) {
      for (let x = lo; x <= hi; x++) {
        if (!inHutCells(HUT_WALLS_AND_DOOR, { x, y }) && terrain.isWalkable(terrain.nodeAt(x, y))) {
          post(sim, x, y, P0);
        }
      }
    }
    expect(
      sim
        .placementProbe(lookBuiltBy(sim.content, HUT, VIKING).id, { player: P0 })
        ?.canPlace(ANCHOR.x, ANCHOR.y),
    ).toBe(true);

    placeHut(sim, P0);

    expect(buildingsPlaced(sim)).toBe(1);
    expect(sim.world.has(covered, Signpost)).toBe(false);
    const standing = signpostNetwork(sim.world).get(P0) ?? [];
    expect(standing.some((s) => s.entity === covered)).toBe(false);
    for (const s of standing) expect(inHutCells(HUT_WALLS_AND_DOOR, { x: s.hx, y: s.hy })).toBe(false);
    expectCachesExact(sim);
  });
});
