import { footprintCellDx, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  BerryBush,
  Building,
  CurrentAtomic,
  DEFAULT_WORK_FLAG_RADIUS,
  DeliveryFlag,
  GroundDrop,
  HerdMember,
  KilledBy,
  MoveGoal,
  PathFollow,
  Position,
  Settler,
  Stockpile,
  stampOwner,
  UnderConstruction,
  WorkFlag,
  YardDeliveryRoute,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, nodeOfPosition, ONE, positionOfNode, Simulation } from '../../../src/index.js';
import { HEX_NEIGHBOUR_OFFSETS } from '../../../src/nav/halfcell.js';
import { findPath } from '../../../src/nav/pathfinding/index.js';
import { placeCarcass } from '../../../src/systems/economy/carcasses.js';
import {
  constructionSystem,
  createBerryBush,
  dynamicBlockOverlay,
  evictWorkFlagsFromFootprint,
  workFlagPlacementTest,
} from '../../../src/systems/index.js';
import { createVehicle } from '../../../src/systems/vehicles/index.js';
import { placing, standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST, testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { addSettlerOfTribe } from '../../fixtures/settler.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import {
  HUT,
  HUT_FOOTPRINT,
  mappedSim,
  terrainOf,
  VIKING,
  WOODCUTTER,
} from '../footprint/building-placement/support.js';

/**
 * Displacement - nothing a house lands on ends up sealed inside its walls. Settlers, from either side:
 * building-first (`evictSettlersFromFootprint`), the moment a plot becomes impassable (a placement onto
 * occupied ground, a construction finish, a home tier upgrade growing the walls), settlers standing inside
 * are pushed to the nearest free cell; settler-first (`evictSettlerFromBlockedSpawn`), a settler spawned
 * onto an already-standing body is pushed out, which is the case an authored map load hits. And work flags
 * (`evictWorkFlagsFromFootprint`): the placement gates ignore flags, so a house may legally land on one.
 * The HUT fixture's body is (0,0)+(1,0) with the door at (-1,0); anchored at (5,5) the body nodes are
 * (5,5) and (6,5), the door (4,5). Its family body adds the growth cell {1,1}, stamped at (7,6) - the
 * odd anchor row shifts odd-dy cells one node +x (`footprintCellDx`) - reserved from level 0, and
 * walls to a flag though not to a walker, which is the flag/settler split these two suites pin.
 */

const PLAYER = 0; // testContent animal tribe - a herd of 3 that searchForLeaders
const COW = 13; // testContent animal tribe - fully passive prey (no combat drive moves it)
const ANCHOR = { x: 5, y: 5 };
const BODY = [
  { x: 5, y: 5 },
  { x: 6, y: 5 },
];

function settlerAtNode(
  sim: Simulation,
  x: number,
  y: number,
  owner?: number,
  tribe: number = VIKING,
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(x, y));
  addSettlerOfTribe(sim, e, {
    tribe,
    jobType: null,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  stampOwner(sim.world, e, owner);
  return e;
}

/** The owner slot of a settler nothing owns: wildlife and scenery fixtures. */
const NO_OWNER = undefined;

/** A herd animal at a node - a `Settler` of an animal tribe with a self-led `HerdMember` and no Owner,
 *  the component shape `spawnAnimalHerd` builds. A passive tribe, so no combat drive ever moves it. */
function animalAtNode(sim: Simulation, x: number, y: number): Entity {
  const e = settlerAtNode(sim, x, y, NO_OWNER, COW);
  sim.world.add(e, HerdMember, { leader: e });
  return e;
}

function nodeOf(sim: Simulation, e: Entity): { x: number; y: number } {
  const p = sim.world.get(e, Position);
  const n = nodeOfPosition(p.x, p.y);
  return { x: n.hx, y: n.hy };
}

function onBody(sim: Simulation, e: Entity): boolean {
  const n = nodeOf(sim, e);
  return BODY.some((c) => c.x === n.x && c.y === n.y);
}

/** The one settler a spawn test created - throws when absent, so a dropped command fails loudly rather
 *  than passing vacuously. */
function spawnedSettler(sim: Simulation): Entity {
  const all = [...sim.world.query(Settler)];
  const [only] = all;
  if (all.length !== 1 || only === undefined) {
    throw new Error(`expected exactly one spawned settler, got ${all.length}`);
  }
  return only;
}

/** Can the settler stand - and therefore leave - where it ended up? Walkable ground, clear of every
 *  building/resource walk-block, which is exactly what the pathfinder demands of a route's mid-cells. */
function standable(sim: Simulation, e: Entity): boolean {
  const terrain = terrainOf(sim);
  const n = nodeOf(sim, e);
  const node = terrain.nodeAt(n.x, n.y);
  return terrain.isWalkable(node) && !dynamicBlockOverlay(sim.world, ctxOf(sim), terrain).has(node);
}

describe('footprint displacement - settlers never end up standing inside walls', () => {
  it('placing a building onto standing settlers pushes them off every body cell', () => {
    const sim = mappedSim();
    const onAnchor = settlerAtNode(sim, 5, 5, PLAYER);
    const onWall = settlerAtNode(sim, 6, 5, PLAYER);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    expect(onBody(sim, onAnchor)).toBe(false);
    expect(onBody(sim, onWall)).toBe(false);
    // Displaced to two DISTINCT free cells (the claim set fans evictees out).
    expect(nodeOf(sim, onAnchor)).not.toEqual(nodeOf(sim, onWall));
  });

  it('spares the door cell - it is the passable gate, not a wall', () => {
    const sim = mappedSim();
    const door = HUT_FOOTPRINT.door;
    const atDoor = settlerAtNode(sim, ANCHOR.x + door.dx, ANCHOR.y + door.dy, PLAYER);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    expect(nodeOf(sim, atDoor)).toEqual({ x: ANCHOR.x + door.dx, y: ANCHOR.y + door.dy });
  });

  it('evicts a neutral settler and a herd animal - ownership never exempts a standing unit', () => {
    const sim = mappedSim();
    const unowned = settlerAtNode(sim, 5, 5); // no Owner - a scenario fixture
    const cow = animalAtNode(sim, 6, 5); // an animal is a Settler without an Owner
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    for (const e of [unowned, cow]) {
      expect(onBody(sim, e)).toBe(false); // off every wall cell…
      expect(standable(sim, e)).toBe(true); // …onto ground it can stand on and leave
    }
    expect(nodeOf(sim, unowned)).not.toEqual(nodeOf(sim, cow)); // fanned onto distinct cells
  });

  it('never lands an evictee on a cell a neutral bystander occupies', () => {
    // Derived, not hardcoded (the flag suite's pattern): learn where a lone evictee lands, then re-run
    // with a neutral unit already standing there - the class the spacing drive would never de-stack.
    const lone = mappedSim();
    const solo = settlerAtNode(lone, 5, 5, PLAYER);
    lone.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(lone.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    lone.step();
    const contested = nodeOf(lone, solo);

    const sim = mappedSim();
    const evictee = settlerAtNode(sim, 5, 5, PLAYER);
    const bystander = animalAtNode(sim, contested.x, contested.y);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    expect(nodeOf(sim, bystander)).toEqual(contested); // the sitting unit never moves…
    expect(nodeOf(sim, evictee)).not.toEqual(contested); // …and the evictee goes around it
    expect(onBody(sim, evictee)).toBe(false);
  });

  it('a construction finish evicts a stray that wandered onto the plot mid-build', () => {
    const sim = mappedSim();
    // A HUT site raised by hand (empty construction cost → finishes on the first construction tick).
    const site = sim.world.create();
    sim.world.add(site, Position, positionOfNode(ANCHOR.x, ANCHOR.y));
    sim.world.add(site, Building, {
      ...standingHouse(sim.content, HUT, VIKING),
      built: fx.fromInt(0),
      level: 0,
    });
    sim.world.add(site, UnderConstruction, { labor: fx.fromInt(0) });
    sim.world.add(site, Stockpile, { amounts: new Map<number, number>() });
    const stray = settlerAtNode(sim, 6, 5, PLAYER);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(site, Building).built).toBe(ONE); // finished this tick
    expect(onBody(sim, stray)).toBe(false); // and the stray was pushed outside the walls
  });

  it('a settler spawned inside a standing house body is pushed outside it', () => {
    const sim = mappedSim();
    // The authored map-load order: every `placeBuilding` enqueues BEFORE any `spawnSettler`, so the
    // building's own eviction pass runs while the settler does not yet exist - the spawn push is what
    // covers this. Both land in one tick, exactly as `enqueuePlacements` sends them.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, tribe: VIKING, x: 6, y: 5, owner: PLAYER });
    sim.step();
    const walled = spawnedSettler(sim);
    expect(onBody(sim, walled)).toBe(false);
    // The point of the push: the settler stands somewhere it can actually walk out of.
    expect(standable(sim, walled)).toBe(true);
  });

  it('frees a fully enclosed spawn - the only case that is genuinely stuck', () => {
    // `findPath` exempts a blocked START, so standing on a body cell is not itself a wedge: a settler
    // walks off as soon as ONE step is passable. Only a cell whose every lattice neighbour is blocked has
    // no way out. KEEP's body is exactly that: the anchor plus its six lattice neighbours, so a settler
    // on the anchor is truly walled in.
    const KEEP = 30;
    const SOLID = [{ dx: 0, dy: 0 }, ...HEX_NEIGHBOUR_OFFSETS.map(({ dx, dy }) => ({ dx, dy }))];
    const content = parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        tribes: [{ typeId: VIKING, id: 'viking', kind: 'civilization' }],
        goods: [{ typeId: 0, id: 'none' }],
        jobs: [{ typeId: 0, id: 'idle' }],
        landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
        buildings: [{ typeId: KEEP, id: 'keep', kind: 'workplace', footprint: { blocked: SOLID } }],
      }),
    );
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(16, 16) });
    const keep = sim.world.create();
    sim.world.add(keep, Position, positionOfNode(8, 8));
    sim.world.add(keep, Building, { ...standingHouse(sim.content, KEEP, VIKING), built: ONE, level: 0 });

    const terrain = terrainOf(sim);
    const walled = terrain.nodeAt(8, 8);
    const away = terrain.nodeAt(2, 2);
    const blocks = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    // The fixture proves itself: the authored cell really has no route out before the push.
    expect(findPath(terrain, walled, away, blocks)).toBeNull();

    sim.enqueueSetup({ kind: 'spawnSettler', jobType: 0, tribe: VIKING, x: 8, y: 8, owner: PLAYER });
    sim.step();
    const freed = spawnedSettler(sim);
    const at = nodeOf(sim, freed);
    expect(at).not.toEqual({ x: 8, y: 8 }); // pushed off the walled anchor…
    // …and it can now actually walk away, which is the whole point.
    expect(findPath(terrain, terrain.nodeAt(at.x, at.y), away, blocks)).not.toBeNull();
  });

  it('a settler spawned on the door cell is pushed off it - the doorway is ground to cross, not a stand', () => {
    const sim = mappedSim();
    const door = HUT_FOOTPRINT.door;
    const at = { x: ANCHOR.x + door.dx, y: ANCHOR.y + door.dy };
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: WOODCUTTER,
      tribe: VIKING,
      x: at.x,
      y: at.y,
      owner: PLAYER,
    });
    sim.step();
    const spawned = spawnedSettler(sim);
    expect(nodeOf(sim, spawned)).not.toEqual(at);
    expect(standable(sim, spawned)).toBe(true);
  });

  it('a home tier upgrade evicts settlers from the cells the larger footprint encloses', () => {
    const HOME_S = 20; // 1-node body
    const HOME_L = 21; // grows one node east
    const STONE = 1;
    const content = parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        tribes: [{ typeId: VIKING, id: 'viking', kind: 'civilization' }],
        goods: [
          { typeId: 0, id: 'none' },
          { typeId: STONE, id: 'stone' },
        ],
        jobs: [{ typeId: 0, id: 'idle' }],
        landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
        buildings: [
          {
            typeId: HOME_S,
            id: 'home_level_00',
            kind: 'home',
            homeSize: 1,
            construction: [{ goodType: STONE, amount: 1 }],
            footprint: { blocked: [{ dx: 0, dy: 0 }] },
            upgradeTarget: HOME_L,
          },
          {
            typeId: HOME_L,
            id: 'home_level_01',
            kind: 'home',
            homeSize: 2,
            construction: [{ goodType: STONE, amount: 1 }],
            footprint: {
              blocked: [
                { dx: 0, dy: 0 },
                { dx: 1, dy: 0 },
              ],
            },
          },
        ],
      }),
    );
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(16, 16) });
    const home = sim.world.create();
    sim.world.add(home, Position, positionOfNode(5, 5));
    sim.world.add(home, Building, { ...standingHouse(sim.content, HOME_S, VIKING), built: ONE, level: 0 });
    sim.world.add(home, Stockpile, { amounts: new Map<number, number>() });
    const beside = settlerAtNode(sim, 6, 5, PLAYER); // legal today, enclosed by HOME_L's body
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: home });
    sim.step(); // opens the upgrade site (the small body doesn't reach (6,5) - the settler stays)
    // Deliver the difference and hammer the site out by hand; the finish adopts the larger tier.
    sim.world.mut(home, Stockpile).amounts.set(STONE, 1);
    sim.world.mut(home, UnderConstruction).labor = ONE;
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(home, Building).buildingType).toBe(HOME_L); // upgraded
    expect(nodeOf(sim, beside)).not.toEqual({ x: 6, y: 5 }); // and the settler stepped aside
  });
});

/**
 * The sealed-nook rule: a stamp that closes the last open lattice side of a still-walkable cell it
 * touches displaces the settler resting there (the real repro: the upgrade scene's builder hammered from
 * the one-node gap between the HQ and the home, and the finished tier-2 wall sealed it - he rested on
 * under the HQ sprite for good). The fixture: HOME_S at (5,5) upgrades to HOME_L, whose body grows to
 * (6,5); a neighbour blocks the other five lattice neighbours of the nook at (7,5), so the finish seals it.
 */
describe('footprint displacement - a finish that seals a nook beside the body displaces its occupant', () => {
  const HOME_S = 20;
  const HOME_L = 21;
  const NOOK_WALLS = 22;
  const NOOK_WALLS_DOORED = 23; // same walls, door on its own anchor - the nook cell becomes a designated stand
  const STONE = 1;
  const NOOK = { x: 7, y: 5 };
  /** The side HOME_L's grown body closes: the nook's west neighbour (6,5). */
  const WEST = { dx: -1, dy: 0 };
  // Anchored on the nook, the walls stamp its lattice neighbours but the west one.
  const NOOK_WALLS_BODY = HEX_NEIGHBOUR_OFFSETS.filter((c) => c.dx !== WEST.dx || c.dy !== WEST.dy).map(
    ({ dx, dy }) => ({ dx, dy }),
  );

  function nookContent() {
    return parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        tribes: [{ typeId: VIKING, id: 'viking', kind: 'civilization' }],
        goods: [
          { typeId: 0, id: 'none' },
          { typeId: STONE, id: 'stone' },
        ],
        jobs: [{ typeId: 0, id: 'idle' }],
        landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
        buildings: [
          {
            typeId: HOME_S,
            id: 'home_level_00',
            kind: 'home',
            homeSize: 1,
            construction: [{ goodType: STONE, amount: 1 }],
            footprint: { blocked: [{ dx: 0, dy: 0 }] },
            upgradeTarget: HOME_L,
          },
          {
            typeId: HOME_L,
            id: 'home_level_01',
            kind: 'home',
            homeSize: 2,
            construction: [{ goodType: STONE, amount: 1 }],
            footprint: {
              blocked: [
                { dx: 0, dy: 0 },
                { dx: 1, dy: 0 },
              ],
            },
          },
          {
            typeId: NOOK_WALLS,
            id: 'nook_walls',
            kind: 'workplace',
            footprint: { blocked: NOOK_WALLS_BODY },
          },
          {
            typeId: NOOK_WALLS_DOORED,
            id: 'nook_walls_doored',
            kind: 'workplace',
            footprint: { blocked: NOOK_WALLS_BODY, door: { dx: 0, dy: 0 } },
          },
        ],
      }),
    );
  }

  /** A built HOME_S at (5,5), the walls anchored ON the nook cell, then the upgrade hammered out. */
  function sealNook(wallsType: number | null): Simulation {
    const sim = new Simulation({ seed: 1, content: nookContent(), map: grassNodeMap(16, 16) });
    const home = sim.world.create();
    sim.world.add(home, Position, positionOfNode(5, 5));
    sim.world.add(home, Building, { ...standingHouse(sim.content, HOME_S, VIKING), built: ONE, level: 0 });
    sim.world.add(home, Stockpile, { amounts: new Map<number, number>() });
    if (wallsType !== null) {
      const walls = sim.world.create();
      sim.world.add(walls, Position, positionOfNode(NOOK.x, NOOK.y));
      sim.world.add(walls, Building, {
        ...standingHouse(sim.content, wallsType, VIKING),
        built: ONE,
        level: 0,
      });
    }
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: home });
    sim.step();
    sim.world.mut(home, Stockpile).amounts.set(STONE, 1);
    sim.world.mut(home, UnderConstruction).labor = ONE;
    return sim;
  }

  it('displaces the resting settler out of the sealed nook', () => {
    const sim = sealNook(NOOK_WALLS);
    const wedged = settlerAtNode(sim, NOOK.x, NOOK.y, PLAYER);
    constructionSystem(sim.world, ctxOf(sim));
    expect(nodeOf(sim, wedged)).not.toEqual(NOOK); // pushed out…
    expect(standable(sim, wedged)).toBe(true); // …onto ground it can stand on and leave
  });
});

/**
 * An upgrade finish on settlers bound for the grown walls. The tier-2 body grows from the anchor node to a
 * 7x5 block, so its inner cells have no unblocked neighbour: a settler left there can never route out.
 */
describe('footprint displacement - an upgrade finish never walls in a settler on its way', () => {
  const HOME_S = 20;
  const HOME_L = 21;
  const STONE = 1;
  const HOME = { x: 10, y: 10 };
  const HALF_WIDTH = 3;
  const HALF_DEPTH = 2;

  /** `hole` leaves one cell of the grown block open; `door` sets HOME_L's door cell. */
  function upgradingHome(
    shape: { hole?: { dx: number; dy: number }; door?: { dx: number; dy: number } } = {},
  ): { sim: Simulation; home: Entity } {
    const grown = [];
    for (let dy = -HALF_DEPTH; dy <= HALF_DEPTH; dy++) {
      for (let dx = -HALF_WIDTH; dx <= HALF_WIDTH; dx++) {
        if (dx !== shape.hole?.dx || dy !== shape.hole?.dy) grown.push({ dx, dy });
      }
    }
    const content = parseContentSet(
      withLooks({
        manifest: TEST_MANIFEST,
        tribes: [{ typeId: VIKING, id: 'viking', kind: 'civilization' }],
        goods: [
          { typeId: 0, id: 'none' },
          { typeId: STONE, id: 'stone' },
        ],
        jobs: [{ typeId: 0, id: 'idle' }],
        landscape: [{ typeId: 0, id: 'grass', walkable: true, buildable: true }],
        buildings: [
          {
            typeId: HOME_S,
            id: 'home_level_00',
            kind: 'home',
            homeSize: 1,
            construction: [{ goodType: STONE, amount: 1 }],
            footprint: { blocked: [{ dx: 0, dy: 0 }] },
            upgradeTarget: HOME_L,
          },
          {
            typeId: HOME_L,
            id: 'home_level_01',
            kind: 'home',
            homeSize: 2,
            construction: [{ goodType: STONE, amount: 1 }],
            footprint: { blocked: grown, ...(shape.door !== undefined ? { door: shape.door } : {}) },
          },
        ],
      }),
    );
    const sim = new Simulation({ seed: 1, content, map: grassNodeMap(24, 24) });
    const home = sim.world.create();
    sim.world.add(home, Position, positionOfNode(HOME.x, HOME.y));
    sim.world.add(home, Building, { ...standingHouse(sim.content, HOME_S, VIKING), built: ONE, level: 0 });
    sim.world.add(home, Stockpile, { amounts: new Map<number, number>() });
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: home });
    sim.step();
    return { sim, home };
  }

  /** Deliver the difference and hammer the site out, so the next construction pass adopts HOME_L. */
  function readyToFinish(sim: Simulation, home: Entity): void {
    sim.world.mut(home, Stockpile).amounts.set(STONE, 1);
    sim.world.mut(home, UnderConstruction).labor = ONE;
  }

  function insideGrownBody(sim: Simulation, e: Entity): boolean {
    const n = nodeOf(sim, e);
    return Math.abs(n.x - HOME.x) <= HALF_WIDTH && Math.abs(n.y - HOME.y) <= HALF_DEPTH;
  }

  it('stops a walker whose route ends inside the grown walls short of them', () => {
    const { sim, home } = upgradingHome();
    const walker = settlerAtNode(sim, 3, 11, PLAYER);
    sim.world.add(walker, MoveGoal, { cell: terrainOf(sim).nodeAt(12, 11) }); // legal ground until the finish
    sim.step();
    expect(sim.world.has(walker, PathFollow)).toBe(true); // routed before the walls grow
    readyToFinish(sim, home);
    for (let i = 0; i < 400 && sim.world.has(walker, PathFollow); i++) sim.step();
    expect(sim.world.get(home, Building).buildingType).toBe(HOME_L);
    expect(sim.world.has(walker, PathFollow)).toBe(false); // it gave up on the walled-in goal…
    expect(insideGrownBody(sim, walker)).toBe(false); // …outside the walls
    expect(standable(sim, walker)).toBe(true);
  });

  it('evicts a walker from a hole the grown walls enclose on every side', () => {
    const { sim, home } = upgradingHome({ hole: { dx: 2, dy: 0 } });
    const walker = settlerAtNode(sim, 12, 10, PLAYER); // on the hole: open ground, no way out
    sim.world.add(walker, MoveGoal, { cell: terrainOf(sim).nodeAt(20, 20) });
    readyToFinish(sim, home);
    constructionSystem(sim.world, ctxOf(sim));
    expect(insideGrownBody(sim, walker)).toBe(false);
    expect(standable(sim, walker)).toBe(true);
  });

  it('moves a settler standing in the passage the walls keep open to a ringed door off it', () => {
    // The door sits one row inside the block, so the walk-block also opens the edge cell below it.
    const { sim, home } = upgradingHome({ door: { dx: 0, dy: HALF_DEPTH - 1 } });
    const passage = { x: HOME.x, y: HOME.y + HALF_DEPTH };
    const inPassage = settlerAtNode(sim, passage.x, passage.y, PLAYER);
    readyToFinish(sim, home);
    constructionSystem(sim.world, ctxOf(sim));
    expect(nodeOf(sim, inPassage)).not.toEqual(passage);
    expect(insideGrownBody(sim, inPassage)).toBe(false);
    expect(standable(sim, inPassage)).toBe(true);
  });
});

/** A bare flag marker at a node - a gatherer-less `Position + DeliveryFlag`, which is all the geometry
 *  half of the push-out reads. */
function flagAtNode(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(x, y));
  sim.world.add(e, DeliveryFlag, {});
  return e;
}

/** The HUT's family body anchored at ANCHOR: the level-0 walls plus the growth cell a level-0 house
 *  already reserves. Wider than BODY (the walk-block set) - flag legality is family-body-wide. */
const FAMILY_BODY = HUT_FOOTPRINT.familyBody.map((c) => ({
  x: ANCHOR.x + footprintCellDx(ANCHOR.y, c),
  y: ANCHOR.y + c.dy,
}));

describe('footprint displacement - a work flag is never sealed inside a placed house', () => {
  it('a house placed onto a flag pushes it to a legal field it could be re-planted on', () => {
    const sim = mappedSim();
    const flag = flagAtNode(sim, ANCHOR.x, ANCHOR.y); // on the anchor, under the walls-to-be
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    const at = nodeOf(sim, flag);
    expect(FAMILY_BODY).not.toContainEqual(at); // off the body…
    const terrain = terrainOf(sim);
    // …and onto ground the plant rule actually accepts - the invariant the push exists to restore.
    // Ignoring the flag itself, exactly as `setWorkFlag` does: a marker occupies its own cell.
    expect(workFlagPlacementTest(sim.world, sim.content, terrain, flag)(terrain.nodeAt(at.x, at.y))).toBe(
      true,
    );
  });

  it('never pushes a flag onto a cell another flag already holds', () => {
    // Derived, not hardcoded: run the push once to learn where a lone flag lands, then re-run with a
    // bystander already sitting there. Two flags placed side by side would pass even against a stale
    // blocker set (each has its own nearest cell), so the contested cell has to be the SAME one.
    const lone = mappedSim();
    const solo = flagAtNode(lone, ANCHOR.x, ANCHOR.y);
    lone.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(lone.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    lone.step();
    const contested = nodeOf(lone, solo);

    const sim = mappedSim();
    const evicted = flagAtNode(sim, ANCHOR.x, ANCHOR.y);
    const bystander = flagAtNode(sim, contested.x, contested.y); // legal ground, outside the body
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    expect(nodeOf(sim, bystander)).toEqual(contested); // the sitting flag never moves…
    expect(nodeOf(sim, evicted)).not.toEqual(contested); // …and the evicted one goes around it
    expect(FAMILY_BODY).not.toContainEqual(nodeOf(sim, evicted));
  });

  it('sheds the gatherer delivery + nav state that cached the old flag position', () => {
    // Called directly: a full step would re-plan the gatherer in the same tick, hiding whether the
    // eviction itself cleared the stale state.
    const sim = mappedSim();
    const flag = flagAtNode(sim, ANCHOR.x, ANCHOR.y);
    const gatherer = settlerAtNode(sim, 10, 10, PLAYER);
    sim.world.add(gatherer, WorkFlag, { flag, radius: DEFAULT_WORK_FLAG_RADIUS });
    sim.world.add(gatherer, YardDeliveryRoute, {
      flag,
      goodType: 1,
      goal: terrainOf(sim).nodeAt(ANCHOR.x, ANCHOR.y), // the yard node beside the OLD position
      failed: false,
    });
    addCurrentAtomic(sim.world, gatherer, {
      atomicId: 0,
      duration: 10,
      effect: { kind: 'pileup', store: flag },
      targetEntity: flag,
      targetTile: null,
    });
    sim.world.add(gatherer, MoveGoal, { cell: terrainOf(sim).nodeAt(ANCHOR.x, ANCHOR.y) });

    const house = sim.world.create();
    sim.world.add(house, Position, positionOfNode(ANCHOR.x, ANCHOR.y));
    sim.world.add(house, Building, { ...standingHouse(sim.content, HUT, VIKING), built: ONE, level: 0 });
    evictWorkFlagsFromFootprint(sim.world, ctxOf(sim), house);

    expect(FAMILY_BODY).not.toContainEqual(nodeOf(sim, flag)); // the marker moved…
    expect(sim.world.get(gatherer, WorkFlag).flag).toBe(flag); // …the binding survives (same entity)…
    // …and every cache of the old position is gone, so the gatherer re-plans against the new one.
    expect(sim.world.has(gatherer, YardDeliveryRoute)).toBe(false);
    expect(sim.world.has(gatherer, CurrentAtomic)).toBe(false); // the in-flight pileup into this flag
    expect(sim.world.has(gatherer, MoveGoal)).toBe(false);
  });
});

describe('footprint displacement - loose goods never end up buried under walls', () => {
  const WOOD_GOOD = 1; // testContent wood
  const STONE_GOOD = 4; // testContent stone

  /** Every loose pile (a positioned Stockpile that is not a building store), ascending id. */
  function loosePiles(sim: Simulation): Entity[] {
    return [...sim.world.query(Stockpile, Position)]
      .filter((e) => !sim.world.has(e, Building))
      .sort((a, b) => a - b);
  }

  function pileAtNode(
    sim: Simulation,
    x: number,
    y: number,
    good: number,
    amount: number,
    trunk = false,
  ): Entity {
    const e = sim.world.create();
    sim.world.add(e, Position, positionOfNode(x, y));
    sim.world.add(e, Stockpile, { amounts: new Map([[good, amount]]) });
    if (trunk) sim.world.add(e, GroundDrop, { goodType: good });
    return e;
  }

  /** A hand-raised HUT site at the anchor (empty cost → finishes on the first construction tick). */
  function handRaisedSite(sim: Simulation): Entity {
    const site = sim.world.create();
    sim.world.add(site, Position, positionOfNode(ANCHOR.x, ANCHOR.y));
    sim.world.add(site, Building, {
      ...standingHouse(sim.content, HUT, VIKING),
      built: fx.fromInt(0),
      level: 0,
    });
    sim.world.add(site, UnderConstruction, { labor: fx.fromInt(0) });
    sim.world.add(site, Stockpile, { amounts: new Map<number, number>() });
    return site;
  }

  it('placing a building onto piles displaces them outside the walls, goods conserved', () => {
    const sim = mappedSim();
    pileAtNode(sim, 5, 5, WOOD_GOOD, 3, true); // a felled trunk on the anchor
    pileAtNode(sim, 6, 5, STONE_GOOD, 2); // a bare heap on the wall cell
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    const piles = loosePiles(sim);
    expect(piles).toHaveLength(2);
    for (const pile of piles) {
      expect(onBody(sim, pile)).toBe(false); // off every wall cell…
      expect(standable(sim, pile)).toBe(true); // …on ground a fetcher can stand on
    }
    // Goods conserved, the trunk marker carried over (a gatherer still reclaims its drop), and the two
    // piles landed on DISTINCT cells (one pile per landing tile - no burying a good under another).
    const trunk = piles.find((p) => sim.world.has(p, GroundDrop));
    const heap = piles.find((p) => !sim.world.has(p, GroundDrop));
    if (trunk === undefined || heap === undefined) throw new Error('expected a trunk and a heap');
    expect(sim.world.get(trunk, Stockpile).amounts.get(WOOD_GOOD)).toBe(3);
    expect(sim.world.get(trunk, GroundDrop).goodType).toBe(WOOD_GOOD);
    expect(sim.world.get(heap, Stockpile).amounts.get(STONE_GOOD)).toBe(2);
    expect(nodeOf(sim, trunk)).not.toEqual(nodeOf(sim, heap));
  });

  it('spares a heap on the door cell - the door stays a reachable stand', () => {
    const sim = mappedSim();
    const door = HUT_FOOTPRINT.door;
    const heap = pileAtNode(sim, ANCHOR.x + door.dx, ANCHOR.y + door.dy, WOOD_GOOD, 2);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, HUT, VIKING),
      x: ANCHOR.x,
      y: ANCHOR.y,
    });
    sim.step();
    expect(nodeOf(sim, heap)).toEqual({ x: ANCHOR.x + door.dx, y: ANCHOR.y + door.dy });
  });

  it('a construction finish displaces a pile set down on the plot mid-build', () => {
    const sim = mappedSim();
    handRaisedSite(sim);
    const pile = pileAtNode(sim, 6, 5, WOOD_GOOD, 1);
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(pile, Stockpile)).toBe(false); // displacement is destroy + create…
    const [moved] = loosePiles(sim);
    if (moved === undefined) throw new Error('expected the displaced pile');
    expect(onBody(sim, moved)).toBe(false); // …and the successor lies outside the finished walls
    expect(sim.world.get(moved, Stockpile).amounts.get(WOOD_GOOD)).toBe(1);
  });

  it('a finish razes decor standing in the reserved zone - the placement rule, re-applied when a tier can grow', () => {
    const sim = mappedSim();
    handRaisedSite(sim);
    const bush = createBerryBush(sim.world, { x: 6, y: 6 }); // the growth cell - inside the reserved zone
    constructionSystem(sim.world, ctxOf(sim));
    expect(sim.world.tryGet(bush, BerryBush)).toBeUndefined();
  });
});

/** The walls of a wonder ring open ground no walk reaches. The fixture is a thick ring round a court wider
 *  than the lone landing search, so the way out crosses the whole body. */
describe('footprint displacement - nothing is left in a courtyard the walls enclose', () => {
  const WONDER = 40;
  const MEAT_GOOD = 1;
  const HANDCART = 1;
  const COURT_RADIUS = 9;
  const WALL_RADIUS = 12;
  const SIZE = 60;
  const AT = 30;

  const span = Array.from({ length: 2 * WALL_RADIUS + 1 }, (_, i) => i - WALL_RADIUS);
  const ring = span
    .flatMap((dy) => span.map((dx) => ({ dx, dy })))
    .filter(({ dx, dy }) => Math.max(Math.abs(dx), Math.abs(dy)) > COURT_RADIUS);

  function courtSim(): Simulation {
    const base = testContent();
    const content = parseContentSet(
      withLooks({
        ...base,
        buildings: [
          ...base.buildings,
          { typeId: WONDER, id: 'court', kind: 'workplace', footprint: { blocked: ring } },
        ],
      }),
    );
    return new Simulation({ seed: 1, content, map: grassNodeMap(SIZE, SIZE) });
  }

  it('moves settlers, goods, carcasses and carts out past the walls', () => {
    const sim = courtSim();
    const settlers = [
      settlerAtNode(sim, AT, AT, PLAYER), // mid-court
      settlerAtNode(sim, AT + COURT_RADIUS + 1, AT, PLAYER), // on the inner wall: the court is nearest
    ];
    const pile = sim.world.create();
    sim.world.add(pile, Position, positionOfNode(AT - 2, AT));
    sim.world.add(pile, Stockpile, { amounts: new Map([[MEAT_GOOD, 3]]) });
    placeCarcass(sim.world, sim.content, AT, AT + 3, {
      resource: { goodType: MEAT_GOOD, remaining: 2, harvestAtomic: 0 },
      layers: [],
      killedBy: settlers[0] as Entity,
    });
    const cart = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: HANDCART,
      x: AT + 3,
      y: AT - 3,
      owner: PLAYER,
      tribe: VIKING,
    });
    if (cart === null) throw new Error('setup: a cart');
    sim.enqueueSetup({ kind: 'placeBuilding', ...placing(sim.content, WONDER, VIKING), x: AT, y: AT });
    sim.step();

    const terrain = terrainOf(sim);
    const blocks = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    const piles = [...sim.world.query(Stockpile, Position)].filter((e) => !sim.world.has(e, Building));
    const carcasses = [...sim.world.query(KilledBy, Position)];
    const moved = { settlers, piles, carcasses, carts: [cart] };
    const walledIn = Object.entries(moved).flatMap(([kind, all]) =>
      all
        .map((e) => nodeOf(sim, e))
        .filter(({ x, y }) => findPath(terrain, terrain.nodeAt(x, y), terrain.nodeAt(1, 1), blocks) === null)
        .map((at) => ({ kind, at })),
    );
    expect([piles.length, carcasses.length]).toEqual([1, 1]);
    expect(walledIn).toEqual([]);
  });
});
