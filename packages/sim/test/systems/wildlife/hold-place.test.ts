import { describe, expect, it } from 'vitest';
import {
  Anger,
  HerdMember,
  HoldsPlace,
  MoveGoal,
  Position,
  Settler,
  StayPoint,
  WildHabitat,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { type NodeId, positionOfNode, Simulation, type TerrainGraph } from '../../../src/index.js';
import { type SystemContext, wildlifeSystem } from '../../../src/systems/index.js';
import { ANIMAL_SPACING_NODES } from '../../../src/systems/movement/spacing.js';
import { manhattan } from '../../../src/systems/spatial/metric.js';
import { entityNode } from '../../../src/systems/spatial/nodes.js';
import { holdGroupPlaces, leashGroup } from '../../../src/systems/wildlife/scripted-range.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassCellMap as grassMap } from '../../fixtures/terrain.js';
import { TREE_MAX_LEVEL, treeAt, treeContent } from '../../fixtures/trees.js';
import { STAG, wildAt, wildContent } from '../../fixtures/wildlife.js';

/** Tests for an animal that holds its place. The fixture STAG keeps within 4 points of its stay point
 *  (fixtures/wildlife.ts). Coordinates are half-cell nodes. */

/** Ticks for spawned holders to part and settle, and the ticks after during which none may move. */
const SETTLE_TICKS = 1500;
const WATCH_TICKS = 1500;
const WATCH_EVERY = 50;
/** The range a script sends the test herd into. */
const LEASH = 3;
/** The tree fixture content's bear, a herd animal. */
const BEAR = 10;

function sim(): Simulation {
  return new Simulation({ seed: 1, content: wildContent(), map: grassMap(40, 20) });
}

function at(s: Simulation, tick: number): SystemContext {
  return { ...ctxOf(s), tick };
}

function terrainOf(s: Simulation): TerrainGraph {
  const terrain = s.terrain;
  if (terrain === undefined) throw new Error('the fixture needs a map');
  return terrain;
}

function leading(s: Simulation, x: number, y: number): Entity {
  const e = wildAt(s, STAG, x, y);
  s.world.add(e, HerdMember, { leader: e });
  return e;
}

/** A holder standing at (x, y) whose point is `point`. */
function holderAt(s: Simulation, x: number, y: number, point: NodeId): Entity {
  const e = leading(s, x, y);
  s.world.add(e, HoldsPlace, { point });
  return e;
}

function stags(s: Simulation): Entity[] {
  return [...s.world.canonicalQuery(Settler, WildHabitat)].filter(
    (e) => s.world.get(e, Settler).tribe === STAG,
  );
}

describe('holding the place - the stay decision', () => {
  it('walks back to its exact point from within its species stay range', () => {
    const s = sim();
    const point = terrainOf(s).nodeAt(40, 20);
    const holder = holderAt(s, 43, 20, point);

    wildlifeSystem(s.world, at(s, 1));

    expect(s.world.get(holder, MoveGoal).cell).toBe(point);
  });

  it('walks back to its point once only its anger holds it after a fight', () => {
    const s = sim();
    const point = terrainOf(s).nodeAt(40, 20);
    const holder = holderAt(s, 43, 20, point);
    s.world.add(holder, Anger, { until: 100 });

    wildlifeSystem(s.world, at(s, 1));

    expect(s.world.get(holder, MoveGoal).cell).toBe(point);
  });

  it('beside its point, waits while a roaming animal stands there', () => {
    const s = sim();
    const point = terrainOf(s).nodeAt(40, 20);
    leading(s, 40, 20);
    const holder = holderAt(s, 42, 20, point);

    wildlifeSystem(s.world, at(s, 1));

    expect(s.world.has(holder, MoveGoal)).toBe(false);
    expect(s.world.get(holder, HoldsPlace).point).toBe(point);
  });

  it('beside its point, takes its spot when another holder holds its own place there', () => {
    const s = sim();
    const terrain = terrainOf(s);
    const point = terrain.nodeAt(40, 20);
    holderAt(s, 40, 20, point);
    const holder = holderAt(s, 42, 20, point);

    wildlifeSystem(s.world, at(s, 1));

    expect(s.world.has(holder, MoveGoal)).toBe(false);
    expect(s.world.get(holder, HoldsPlace).point).toBe(terrain.nodeAt(42, 20));
    expect(s.world.get(holder, StayPoint).cell).toBe(terrain.nodeAt(42, 20));
  });

  it('of two holders waiting either side of one point, the lower id walks in and the other stays aside', () => {
    const s = sim();
    const terrain = terrainOf(s);
    const point = terrain.nodeAt(40, 20);
    const first = holderAt(s, 39, 20, point);
    const second = holderAt(s, 41, 20, point);
    for (let t = 0; t < SETTLE_TICKS; t++) s.step();

    expect(entityNode(s.world, terrain, first)).toBe(point);
    expect(s.world.get(second, HoldsPlace).point).toBe(entityNode(s.world, terrain, second));
    expect(manhattan(terrain, point, s.world.get(second, HoldsPlace).point)).toBeGreaterThanOrEqual(
      ANIMAL_SPACING_NODES,
    );
  });

  it('on a point a tree covers, walks off to open ground and makes that its point', () => {
    const s = new Simulation({ seed: 1, content: treeContent(), map: grassMap(40, 20) });
    const terrain = terrainOf(s);
    const covered = terrain.nodeAt(20, 20);
    treeAt(s, 20, 20, TREE_MAX_LEVEL);
    const holder = wildAt(s, BEAR, 20, 20);
    s.world.add(holder, HerdMember, { leader: holder });
    s.world.add(holder, HoldsPlace, { point: covered });

    wildlifeSystem(s.world, at(s, 1));
    const ground = s.world.get(holder, MoveGoal).cell;
    expect(ground).not.toBe(covered);

    s.world.remove(holder, MoveGoal);
    const landing = positionOfNode(terrain.xOf(ground), terrain.yOf(ground));
    s.world.mut(holder, Position).x = landing.x;
    s.world.mut(holder, Position).y = landing.y;
    s.world.mut(holder, WildHabitat).nextStayAt = 2;
    wildlifeSystem(s.world, at(s, 2));
    expect(s.world.get(holder, HoldsPlace).point).toBe(ground);
    expect(s.world.has(holder, MoveGoal)).toBe(false);
  });

  it('far from its point, walks there even when another holder stands on it', () => {
    const s = sim();
    const point = terrainOf(s).nodeAt(40, 20);
    holderAt(s, 40, 20, point);
    const holder = holderAt(s, 10, 10, point);

    wildlifeSystem(s.world, at(s, 1));

    expect(s.world.get(holder, MoveGoal).cell).toBe(point);
  });
});

describe('holding the place - a spawn', () => {
  it('holds the place of a wild animal only, never of one a seat owns', () => {
    const s = sim();
    s.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: STAG, x: 20, y: 20, count: 1, holdsPlace: true });
    s.enqueueSetup({
      kind: 'spawnAnimalHerd',
      tribe: STAG,
      x: 60,
      y: 20,
      count: 1,
      holdsPlace: true,
      owner: 0,
    });
    s.step();
    expect(stags(s).map((e) => s.world.has(e, HoldsPlace))).toEqual([true, false]);
  });

  it('spawned together, holders part once, lead only themselves and then never move', () => {
    const s = sim();
    const terrain = terrainOf(s);
    s.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: STAG, x: 40, y: 20, count: 3, holdsPlace: true });
    s.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: STAG, x: 40, y: 20, count: 1, holdsPlace: true });
    for (let t = 0; t < SETTLE_TICKS; t++) s.step();
    const holders = stags(s);
    const settled = holders.map((e) => entityNode(s.world, terrain, e));
    for (let t = 0; t < WATCH_TICKS; t++) {
      s.step();
      if (t % WATCH_EVERY === 0) expect(holders.map((e) => entityNode(s.world, terrain, e))).toEqual(settled);
    }

    expect(holders).toHaveLength(4);
    for (const e of holders) {
      expect(s.world.has(e, HoldsPlace)).toBe(true);
      expect(s.world.tryGet(e, HerdMember)?.leader).toBe(e);
      expect(s.world.get(e, HoldsPlace).point).toBe(entityNode(s.world, terrain, e));
    }
    for (const [i, a] of settled.entries()) {
      for (const b of settled.slice(i + 1)) {
        expect(manhattan(terrain, a, b)).toBeGreaterThanOrEqual(ANIMAL_SPACING_NODES);
      }
    }
  });
});

describe('holding the place - a script', () => {
  it('a group sent into an area, held and let go gathers into one herd again on its leash', () => {
    const s = sim();
    const terrain = terrainOf(s);
    s.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: STAG, x: 20, y: 20, count: 4 });
    s.step();
    const herd = stags(s);
    leashGroup(s.world, ctxOf(s), terrain, herd, { hx: 50, hy: 24 }, LEASH);
    holdGroupPlaces(s.world, ctxOf(s), herd, true);
    for (let t = 0; t < SETTLE_TICKS; t++) s.step();
    expect(new Set(herd.map((e) => s.world.get(e, HoldsPlace).point)).size).toBe(herd.length);

    holdGroupPlaces(s.world, ctxOf(s), herd, false);
    for (let t = 0; t < SETTLE_TICKS; t++) s.step();

    expect(new Set(herd.map((e) => s.world.get(e, WildHabitat).birth)).size).toBe(1);
    expect(new Set(herd.map((e) => s.world.tryGet(e, HerdMember)?.leader)).size).toBe(1);
  });
});
