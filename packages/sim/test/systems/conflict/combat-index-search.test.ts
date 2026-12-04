import { type ContentSet, hexDistanceBetween, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  DefenceMode,
  diplomacyStance,
  Health,
  Owner,
  Position,
  Resting,
  Settler,
  Sheltering,
  setDiplomacyStance,
  setSettlerJob,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { ONE, positionOfNode, Simulation } from '../../../src/index.js';
import type { BandGround } from '../../../src/systems/conflict/combat-grid.js';
import { CombatIndex } from '../../../src/systems/conflict/combat-index.js';
import { buildingBodyNodes } from '../../../src/systems/conflict/target-node.js';
import {
  isFleeThreat,
  isPriorityCombatTarget,
  isValidTarget,
} from '../../../src/systems/conflict/targeting.js';
import { dropPath } from '../../../src/systems/movement/nav-state.js';
import { MILITARY_MODE, settlerIdentity } from '../../../src/systems/readviews/index.js';
import { ringOffsetCount, ringOffsetDx, ringOffsetDy } from '../../../src/systems/spatial/metric.js';
import { canonicalById, entityNode, NodeBuckets } from '../../../src/systems/spatial/nodes.js';
import { createVehicle } from '../../../src/systems/vehicles/index.js';
import { retypeHouse, standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassCellMap } from '../../fixtures/terrain.js';
import { midColumnStep } from '../../fixtures/waypoints.js';
import { combatantAtNode, P0, P1, VIKING, WOODCUTTER } from './stances/support.js';

/**
 * The combat index answers a nearest-target query by scanning the members of the coarse cells its box
 * overlaps. Its contract is the canonical walk over every node of the band, ring by ring: same winner (min
 * Manhattan distance, then min entity id), same distance, the same `accept` verdicts honoured, and for the
 * `nearestFew` the same (distance, id) order and tail bound. These tests pin that equivalence against a
 * node-by-node reference over randomised crowds, then the order on named cases.
 *
 * Buildings are in the crowd throughout, because they are the members admitted at SEVERAL nodes: a search
 * finds one at the distance to its nearest wall, and lists it once however many of its walls the band
 * holds.
 */

/** 64×64 cells is 128×128 half-cell nodes - eight coarse cells per axis, so boxes straddle cell edges. */
const MAP_CELLS = 64;
const MAP_NODES = MAP_CELLS * 2;
const CROWD = 60;
const KEEPS = 10;
const QUERIES = 40;
const MAX_RADIUS = 24;
const FEW = 4;
/** The rings past the first hit `nearestFew` is asked to keep taking. */
const TAIL_RINGS = 3;
/** The fixture keep: a four-node wall row on `dy` 0, whose `dx` offsets hold on either row parity. Long
 *  enough that one band can cut through it, leaving walls on both sides of a `minDist` floor. */
const KEEP = 30;
const KEEP_WALLS = [0, 1, 2, 3].map((dx) => ({ dx, dy: 0 }));
const KEEP_HP = 1000;
/** A keep retyped in place: a wall row twice as long, so the retype moves its body. */
const LONG_KEEP = 31;
const LONG_KEEP_WALLS = [0, 1, 2, 3, 4, 5, 6, 7].map((dx) => ({ dx, dy: 0 }));
/** How far (nodes) the across-builds test moves a unit to carry it into another coarse cell. */
const MOVED_ACROSS_CELLS = 20;
/** The anchor of the keep the across-builds test retypes. */
const RETYPED_AT = { x: 20, y: 20 };
/** A narrowed band's ground, and the column steps whose start and passed node lie on either side of its
 *  edge: one entering it once its route drops, from a coarse cell the ground's box misses, one leaving it. */
const GROUND = { x: 30, y: 66, radius: 18 };
const ENTERS_FROM = { x: 30, y: 47 };
const LEAVES_FROM = { x: 12, y: 67 };
/** A keep anchored on the last node column of a coarse cell, its other walls in the next one. */
const EDGE_KEEP = { x: 47, y: 20 };
/** A home that shoots its house bow while on alarm with someone inside, and only then ranks first. */
/** A catapult on the last node of a coarse cell, its body one node into the next. */
const CART_AT = { x: 31, y: 20 };
const CART_BODY_REACH = 1;
const SHELTER = 32;
const SHELTER_CAPACITY = 4;
const HOUSE_BOW = 20;
const HOUSE_BOW_RANGE = 12;
/** The fixture's soldier trade, a cart with no weapon and a catapult. */
const SOLDIER = 31;
const HANDCART = 1;
const CATAPULT = 5;
/** The node span the first-tier scene and its queries fill. */
const SCENE_NODES = 48;
/** A third player: at peace with P0 both ways, while P1 holds `enemy` toward it one way only. */
const P2 = 2;
const OWNERS = [P0, P1, P2];

/** A deterministic LCG so a failing draw can be replayed. */
const LCG_MULTIPLIER = 1664525;
const LCG_INCREMENT = 1013904223;
const LCG_MODULUS = 2 ** 32;

type Found = { entity: Entity; distance: number };
type Accept = (e: Entity) => boolean;

function lcg(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
    return state / LCG_MODULUS;
  };
}

/** The fixture content plus the walled {@link KEEP} and {@link LONG_KEEP}, the building types here with a
 *  real body. */
function indexContent(): ContentSet {
  const base = testContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: [
        ...base.buildings,
        {
          typeId: KEEP,
          id: 'keep',
          kind: 'tower',
          hitpoints: KEEP_HP,
          workers: [{ jobType: WOODCUTTER, count: 1 }],
          footprint: { blocked: KEEP_WALLS },
        },
        {
          typeId: LONG_KEEP,
          id: 'long_keep',
          kind: 'tower',
          hitpoints: KEEP_HP,
          workers: [{ jobType: WOODCUTTER, count: 1 }],
          footprint: { blocked: LONG_KEEP_WALLS },
        },
      ],
    }),
  );
}

/** {@link indexContent} plus the {@link SHELTER} and the house bow it shoots. */
function firstTierContent(): ContentSet {
  const base = indexContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: [
        ...base.buildings,
        {
          typeId: SHELTER,
          id: 'shelter',
          kind: 'home',
          hitpoints: KEEP_HP,
          shelterCapacity: SHELTER_CAPACITY,
          footprint: { blocked: KEEP_WALLS },
        },
      ],
      weapons: [
        ...base.weapons,
        {
          typeId: HOUSE_BOW,
          id: 'house_bow',
          tribeType: VIKING,
          minRange: 1,
          maxRange: HOUSE_BOW_RANGE,
          damage: {},
        },
      ],
    }),
  );
}

function mappedSim(seed: number): Simulation {
  return new Simulation({ seed, content: indexContent(), map: grassCellMap(MAP_CELLS, MAP_CELLS) });
}

function terrainOf(sim: Simulation) {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('mapped sim expected');
  return terrain;
}

function crowd(sim: Simulation, draw: () => number): Entity[] {
  const ids: Entity[] = [];
  for (let i = 0; i < CROWD; i++) {
    const x = Math.floor(draw() * MAP_NODES);
    const y = Math.floor(draw() * MAP_NODES);
    // Cycle owners so the presence tallies, the owner skip and the accept filters see every diplomacy.
    ids.push(combatantAtNode(sim, x, y, OWNERS[i % OWNERS.length] ?? P0, MILITARY_MODE.ATTACK));
  }
  return ids;
}

/** An enemy building of `type`, a keep unless named, with its anchor on half-cell node (hx, hy) - a direct
 *  spawn, the test-setup exception. */
function keepAtNode(sim: Simulation, hx: number, hy: number, owner: number, type = KEEP): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, hy));
  sim.world.add(e, Building, { ...standingHouse(sim.content, type, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Health, { hitpoints: KEEP_HP, max: KEEP_HP });
  sim.world.add(e, Owner, { player: owner });
  return e;
}

/** Keeps drawn clear of the east edge, so a wall row is never clipped down to a single node. */
function keeps(sim: Simulation, draw: () => number): Entity[] {
  const ids: Entity[] = [];
  for (let i = 0; i < KEEPS; i++) {
    const x = Math.floor(draw() * (MAP_NODES - KEEP_WALLS.length));
    const y = Math.floor(draw() * MAP_NODES);
    ids.push(keepAtNode(sim, x, y, OWNERS[i % OWNERS.length] ?? P0));
  }
  return ids;
}

/** The reference: every member bucketed at each node the index admits it at - a combatant at its own, a
 *  building at every wall of its body - in canonical order. */
function referenceBuckets(
  sim: Simulation,
  ids: readonly Entity[],
  buildings: readonly Entity[],
): NodeBuckets {
  const terrain = terrainOf(sim);
  const buckets = new NodeBuckets(sim.world, []);
  for (const e of canonicalById(ids)) {
    const node = entityNode(sim.world, terrain, e);
    buckets.insert(e, terrain.xOf(node), terrain.yOf(node));
  }
  for (const b of canonicalById(buildings)) {
    for (const node of buildingBodyNodes(sim.world, ctxOf(sim), terrain, b)) {
      buckets.insert(b, terrain.xOf(node), terrain.yOf(node));
    }
  }
  return buckets;
}

/** The reference `nearestFew`: walk the rings, take every acceptor in (ring, id) order, stop at `limit`, the
 *  band's end, or {@link TAIL_RINGS} past the first hit. */
function ringNearestFew(
  buckets: NodeBuckets,
  x: number,
  y: number,
  minDist: number,
  maxDist: number,
  accept: Accept,
  limit: number,
): Found[] {
  const found: Found[] = [];
  const taken = new Set<Entity>();
  let lastRing = maxDist;
  for (let d = minDist; d <= lastRing && found.length < limit; d++) {
    const ring: Entity[] = [];
    for (let i = 0; i < ringOffsetCount(d); i++) {
      for (const e of buckets.at(x + ringOffsetDx(d, i), y + ringOffsetDy(d, i))) {
        if (!taken.has(e) && accept(e)) {
          taken.add(e);
          ring.push(e);
        }
      }
    }
    ring.sort((a, b) => a - b);
    for (const entity of ring) found.push({ entity, distance: d });
    if (found.length > 0) lastRing = Math.min(lastRing, d + TAIL_RINGS);
  }
  return found.slice(0, limit);
}

/** Build this tick's index over the sim's combatants and buildings, and hold it to the ring walk over `ids`
 *  and `walled` on {@link QUERIES} random bands, with and without a seeker's skip. */
function expectRingWalkAgreement(
  sim: Simulation,
  ids: readonly Entity[],
  walled: readonly Entity[],
  draw: () => number,
): void {
  const index = new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim));
  const reference = referenceBuckets(sim, ids, walled);
  const atWar = (e: Entity, seeker: number): boolean => {
    const owner = sim.world.get(e, Owner).player;
    if (owner === seeker) return false;
    return (
      diplomacyStance(sim.world, seeker, owner) === 'enemy' ||
      diplomacyStance(sim.world, owner, seeker) === 'enemy'
    );
  };
  // The last filter rejects every building (no `Settler`), so both sides of the multi-node case run.
  const accepts: ReadonlyArray<Accept> = [
    () => true,
    (e) => e % 2 === 0,
    (e) => sim.world.get(e, Health).hitpoints > 0 && sim.world.has(e, Settler) && e % 3 !== 0,
  ];
  for (let q = 0; q < QUERIES; q++) {
    const x = Math.floor(draw() * MAP_NODES);
    const y = Math.floor(draw() * MAP_NODES);
    const minDist = Math.floor(draw() * 3);
    const maxDist = minDist + Math.floor(draw() * MAX_RADIUS);
    const accept = accepts[q % accepts.length] ?? accepts[0];
    if (accept === undefined) throw new Error('unreachable');
    expect(index.nearest(x, y, minDist, maxDist, accept, null)).toEqual(
      reference.nearest(x, y, minDist, maxDist, accept),
    );
    expect(index.nearestFew(x, y, minDist, maxDist, accept, FEW, null, TAIL_RINGS)).toEqual(
      ringNearestFew(reference, x, y, minDist, maxDist, accept, FEW),
    );
    // A seeker's skip is exactly a filter admitting only players at war with it either way, so the
    // winner cannot move for any accept that already rejects the rest.
    const seeker = OWNERS[q % OWNERS.length] ?? P0;
    const hostile: Accept = (e) => atWar(e, seeker) && accept(e);
    expect(index.nearest(x, y, minDist, maxDist, accept, seeker)).toEqual(
      reference.nearest(x, y, minDist, maxDist, hostile),
    );
    expect(index.nearestFew(x, y, minDist, maxDist, accept, FEW, seeker, TAIL_RINGS)).toEqual(
      ringNearestFew(reference, x, y, minDist, maxDist, hostile, FEW),
    );
    // A narrowed band keeps exactly the acceptors whose own node stands on its ground.
    const ground = groundAt(sim, Math.floor(draw() * MAP_NODES), Math.floor(draw() * MAP_NODES));
    const narrowed = index.nearestFewOfBestRank(
      x,
      y,
      minDist,
      maxDist,
      () => 0,
      1,
      accept,
      FEW,
      null,
      TAIL_RINGS,
      'manhattan',
      ground,
    );
    expect(narrowed).toEqual(
      ringNearestFew(reference, x, y, minDist, maxDist, (e) => ground.holds(e) && accept(e), FEW),
    );
  }
}

/** The {@link GROUND}-sized ground around node (gx, gy), tested at each member's own node. */
function groundAt(sim: Simulation, gx: number, gy: number): BandGround {
  const terrain = terrainOf(sim);
  return {
    x: gx,
    y: gy,
    radius: GROUND.radius,
    holds: (e) => {
      const node = entityNode(sim.world, terrain, e);
      return hexDistanceBetween(gx, gy, terrain.xOf(node), terrain.yOf(node)) <= GROUND.radius;
    },
  };
}

/** One random crowd: the draws cover every query shape, so further seeds repeat the same branches. */
const CROWD_SEED = 1;

describe('CombatIndex nearest search - equivalent to the node ring walk', () => {
  it('agrees with the ring walk on nearest and nearestFew over a random crowd', () => {
    const draw = lcg(CROWD_SEED);
    const sim = mappedSim(CROWD_SEED);
    for (const [from, to] of [
      [P0, P2],
      [P2, P0],
      [P2, P1],
    ] as const) {
      setDiplomacyStance(sim.world, from, to, 'neutral');
    }
    expectRingWalkAgreement(sim, crowd(sim, draw), keeps(sim, draw), draw);
  });

  it('keeps agreeing across builds as units move, change hands and leave and buildings are placed, razed, handed over and retyped', () => {
    // Both layers outlive a build, so each change must reach the next build.
    const draw = lcg(4);
    const sim = mappedSim(4);
    const ids = crowd(sim, draw);
    const retyped = keepAtNode(sim, RETYPED_AT.x, RETYPED_AT.y, P1);
    const walled = [...keeps(sim, draw), retyped];
    expectRingWalkAgreement(sim, ids, walled, draw);

    // Across coarse cells and within one, then to another owner.
    for (const [i, e] of ids.entries()) {
      if (i % 3 !== 0) continue;
      const step = i % 2 === 0 ? MOVED_ACROSS_CELLS : 1;
      const node = terrainOf(sim).coordsOf(entityNode(sim.world, terrainOf(sim), e));
      const to = positionOfNode((node.x + step) % MAP_NODES, node.y);
      sim.world.mut(e, Position).x = to.x;
      sim.world.mut(e, Position).y = to.y;
    }
    expectRingWalkAgreement(sim, ids, walled, draw);
    const [handedUnit] = ids;
    if (handedUnit === undefined) throw new Error('crowd expected');
    sim.world.add(handedUnit, Owner, { player: P2 });
    expectRingWalkAgreement(sim, ids, walled, draw);

    const stayed = ids.filter((_, i) => i % 2 === 0);
    for (const [i, e] of ids.entries()) if (i % 2 !== 0) sim.world.destroy(e);
    expectRingWalkAgreement(sim, stayed, walled, draw);

    // One change per build, so no change rides on another's rebuild.
    const [razed, handed, ...rest] = walled;
    if (razed === undefined || handed === undefined) throw new Error('keeps expected');
    sim.world.mut(handed, Owner).player = (sim.world.get(handed, Owner).player + 1) % OWNERS.length;
    expectRingWalkAgreement(sim, stayed, walled, draw);
    sim.world.add(handed, Owner, { player: (sim.world.get(handed, Owner).player + 1) % OWNERS.length });
    expectRingWalkAgreement(sim, stayed, walled, draw);
    retypeHouse(sim.content, sim.world.mut(retyped, Building), LONG_KEEP);
    expectRingWalkAgreement(sim, stayed, walled, draw);
    // The far end of the longer row, which only the retyped body holds.
    const farWall = RETYPED_AT.x + LONG_KEEP_WALLS.length - 1;
    expect(
      new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim)).nearest(
        farWall,
        RETYPED_AT.y,
        0,
        0,
        (e) => e === retyped,
        null,
      ),
    ).toEqual({ entity: retyped, distance: 0 });
    sim.world.destroy(razed);
    expectRingWalkAgreement(sim, stayed, [handed, ...rest], draw);
    const placed = keepAtNode(sim, 40, 40, P1);
    expectRingWalkAgreement(sim, stayed, [handed, ...rest, placed], draw);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('reuses one band scan across the two target tiers without staling another band', () => {
    const sim = mappedSim(1);
    const near = combatantAtNode(sim, 10, 10, P1, MILITARY_MODE.ATTACK);
    const far = combatantAtNode(sim, 20, 10, P1, MILITARY_MODE.ATTACK);
    const index = new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim));
    const all: Accept = () => true;
    expect(index.nearest(12, 10, 0, MAX_RADIUS, (e) => e === far, null)).toEqual({
      entity: far,
      distance: 8,
    });
    expect(index.nearest(12, 10, 0, MAX_RADIUS, all, null)).toEqual({ entity: near, distance: 2 });
    expect(index.nearest(12, 10, 3, MAX_RADIUS, all, null)).toEqual({ entity: far, distance: 8 });
    expect(index.nearest(19, 10, 0, MAX_RADIUS, all, null)).toEqual({ entity: far, distance: 1 });
  });
  it('still offers a building felled after the layer was built, and the target filters turn it down', () => {
    // The layer ignores hitpoints: a building felled this tick is reaped only by the cleanup after combat.
    const sim = mappedSim(1);
    const ctx = ctxOf(sim);
    const seeker = combatantAtNode(sim, 10, 10, P0, MILITARY_MODE.ATTACK);
    const enemy = combatantAtNode(sim, 10, 16, P1, MILITARY_MODE.ATTACK);
    const keep = keepAtNode(sim, 11, 10, P1);
    new CombatIndex(sim.world, ctx, terrainOf(sim));
    sim.world.mut(keep, Health).hitpoints = 0;
    const index = new CombatIndex(sim.world, ctx, terrainOf(sim));
    const attacker = settlerIdentity(sim.world, sim.content, seeker);
    expect(index.nearest(10, 10, 0, MAX_RADIUS, () => true, P0)).toEqual({ entity: keep, distance: 1 });
    const pastTheKeep = { entity: enemy, distance: 6 };
    expect(
      index.nearest(10, 10, 0, MAX_RADIUS, (t) => isValidTarget(sim.world, ctx, seeker, attacker, t), P0),
    ).toEqual(pastTheKeep);
    // Counted as firing, so only its hitpoints can turn the fleer's filter down.
    const firing = new Set([keep]);
    expect(
      index.nearest(
        10,
        10,
        0,
        MAX_RADIUS,
        (t) => isFleeThreat(sim.world, ctx, seeker, attacker, t, firing),
        P0,
      ),
    ).toEqual(pastTheKeep);
  });

  it('the building layer verifier flags an Owner write that bypassed the tracked seam', () => {
    const sim = mappedSim(1);
    const keep = keepAtNode(sim, 10, 10, P1);
    new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim));
    expect(sim.world.verifyCaches()).toEqual([]);
    // Defeating the readonly view is the bug the verifier exists to catch: no generation bump.
    (sim.world.get(keep, Owner) as { player: number }).player = P2;
    expect(sim.world.verifyCaches().join('\n')).toContain('combatBuildingLayer');
  });

  it("narrows a band to its ground by each unit's live node, a route dropped after the build included", () => {
    const sim = mappedSim(1);
    const terrain = terrainOf(sim);
    // Both walk a column step from a node on one side of the ground's edge, past one on the other.
    const enters = combatantAtNode(sim, 0, 0, P1, MILITARY_MODE.ATTACK);
    const leaves = combatantAtNode(sim, 0, 0, P1, MILITARY_MODE.ATTACK);
    midColumnStep(sim.world, terrain, enters, ENTERS_FROM.x, ENTERS_FROM.y);
    midColumnStep(sim.world, terrain, leaves, LEAVES_FROM.x, LEAVES_FROM.y);
    const index = new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim));
    const ground = groundAt(sim, GROUND.x, GROUND.y);
    expect([ground.holds(enters), ground.holds(leaves)]).toEqual([false, true]);
    dropPath(sim.world, enters);
    dropPath(sim.world, leaves);
    expect([ground.holds(enters), ground.holds(leaves)]).toEqual([true, false]);

    const found = index.nearestFewOfBestRank(
      GROUND.x,
      GROUND.y,
      0,
      MAX_RADIUS,
      () => 0,
      1,
      () => true,
      FEW,
      P0,
      TAIL_RINGS,
      'hex',
      ground,
    );
    expect(found.map((f) => f.entity)).toEqual([enters]);
  });

  it("keeps a building on a narrowed band's ground at its nearest wall, past the ground's own cells", () => {
    // The keep stands on the ground's east edge, and three of its walls lie in the coarse cell past it.
    const sim = mappedSim(1);
    const keep = keepAtNode(sim, EDGE_KEEP.x, EDGE_KEEP.y, P1);
    const index = new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim));
    const ground = groundAt(sim, EDGE_KEEP.x - GROUND.radius, EDGE_KEEP.y);
    expect(ground.holds(keep)).toBe(true);
    const lastWall = EDGE_KEEP.x + KEEP_WALLS.length - 1;

    const found = index.nearestFewOfBestRank(
      lastWall + 1,
      EDGE_KEEP.y,
      0,
      MAX_RADIUS,
      () => 0,
      1,
      () => true,
      FEW,
      P0,
      TAIL_RINGS,
      'hex',
      ground,
    );
    expect(found).toEqual([{ entity: keep, distance: 1 }]);
  });

  it("keeps a vehicle on a narrowed band's ground at its body past the ground's own cells", () => {
    // No building stands here, so nothing widens the ground's box: the catapult's own node is the box's
    // last, and its body reaches into the coarse cell past it.
    const sim = mappedSim(1);
    const cart = createVehicle(sim.world, ctxOf(sim), {
      vehicleType: CATAPULT,
      x: CART_AT.x,
      y: CART_AT.y,
      tribe: VIKING,
      owner: P1,
    });
    if (cart === null) throw new Error('fixture vehicle missing');
    const index = new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim));
    const ground = groundAt(sim, CART_AT.x - GROUND.radius, CART_AT.y);
    expect(ground.holds(cart)).toBe(true);

    const found = index.nearestFewOfBestRank(
      CART_AT.x + CART_BODY_REACH + 1,
      CART_AT.y,
      0,
      MAX_RADIUS,
      () => 0,
      1,
      () => true,
      FEW,
      P0,
      TAIL_RINGS,
      'hex',
      ground,
    );
    expect(found).toEqual([{ entity: cart, distance: 1 }]);
  });

  it('scans a query nested in an accept into its own buffer, leaving the outer band intact', () => {
    // A candidate filter may query the index again from inside the outer scan.
    const sim = mappedSim(1);
    const outer = [10, 14, 16].map((x) => combatantAtNode(sim, x, 10, P1, MILITARY_MODE.ATTACK));
    const inner = [60, 61, 62].map((x) => combatantAtNode(sim, x, 10, P1, MILITARY_MODE.ATTACK));
    const index = new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim));
    const last = outer[2];
    const innerFinds: Array<Found | null> = [];
    const found = index.nearest(
      12,
      10,
      0,
      10,
      (e) => {
        innerFinds.push(index.nearest(60, 10, 0, 4, () => true, null));
        return e === last;
      },
      null,
    );
    expect(found).toEqual({ entity: last, distance: 4 });
    expect(innerFinds).toEqual(Array(3).fill({ entity: inner[0], distance: 0 }));
  });
});

describe('CombatIndex first-tier search', () => {
  it('finds exactly what the full search finds when both take first-tier targets alone', () => {
    // The grid's tier marks restate `isPriorityCombatTarget`; each member here stands on an edge of it.
    const sim = new Simulation({
      seed: 1,
      content: firstTierContent(),
      map: grassCellMap(MAP_CELLS, MAP_CELLS),
    });
    const { world } = sim;
    const terrain = terrainOf(sim);
    const ctx = ctxOf(sim);
    setDiplomacyStance(world, P0, P1, 'enemy');
    setDiplomacyStance(world, P1, P0, 'enemy');
    const shooting = keepAtNode(sim, 10, 10, P1, SHELTER);
    world.add(shooting, DefenceMode, {});
    const inside = combatantAtNode(sim, 10, 10, P1, MILITARY_MODE.IGNORE);
    world.add(inside, Sheltering, { shelter: shooting });
    world.add(inside, Resting, { at: shooting });
    keepAtNode(sim, 40, 12, P1, SHELTER);
    keepAtNode(sim, 24, 30, P1);
    createVehicle(world, ctx, { vehicleType: HANDCART, x: 20, y: 14, tribe: VIKING, owner: P1 });
    createVehicle(world, ctx, { vehicleType: CATAPULT, x: 6, y: 36, tribe: VIKING, owner: P1 });
    const unowned = combatantAtNode(sim, 30, 20, P1, MILITARY_MODE.ATTACK, { jobType: SOLDIER });
    world.remove(unowned, Owner);
    const retrained = combatantAtNode(sim, 16, 24, P1, MILITARY_MODE.ATTACK, { jobType: SOLDIER });
    const drafted = combatantAtNode(sim, 34, 8, P1, MILITARY_MODE.ATTACK);
    combatantAtNode(sim, 26, 18, P1, MILITARY_MODE.ATTACK, { jobType: SOLDIER });
    new CombatIndex(world, ctx, terrain);
    setSettlerJob(world, retrained, WOODCUTTER);
    setSettlerJob(world, drafted, SOLDIER);
    const index = new CombatIndex(world, ctx, terrain);
    expect(index.firing.has(shooting)).toBe(true);
    const firstTier: Accept = (e) => isPriorityCombatTarget(world, ctx, e, index.firingNow);
    const draw = lcg(CROWD_SEED);
    for (let q = 0; q < QUERIES; q++) {
      const x = Math.floor(draw() * SCENE_NODES);
      const y = Math.floor(draw() * SCENE_NODES);
      const minDist = Math.floor(draw() * 3);
      const maxDist = minDist + Math.floor(draw() * MAX_RADIUS);
      const seeker = q % 2 === 0 ? P0 : null;
      const full = index.nearest(x, y, minDist, maxDist, firstTier, seeker, 'hex');
      expect(index.nearest(x, y, minDist, maxDist, firstTier, seeker, 'hex', true)).toEqual(full);
      if (!index.firstTierWithin(seeker, x, y, maxDist)) expect(full).toBeNull();
      const ground = groundAt(sim, Math.floor(draw() * SCENE_NODES), Math.floor(draw() * SCENE_NODES));
      for (const narrow of [null, ground]) {
        const few = (only: boolean) =>
          index.nearestFewOfBestRank(
            x,
            y,
            minDist,
            maxDist,
            () => 0,
            1,
            firstTier,
            FEW,
            seeker,
            TAIL_RINGS,
            'hex',
            narrow,
            only,
          );
        expect(few(true)).toEqual(few(false));
      }
    }
  });
});

/**
 * `nearestFew` - the nearest several. A defence-mode building picks among this band, so the ORDER is the
 * contract, not just the membership.
 */
describe('CombatIndex.nearestFew - the nearest several', () => {
  const all: Accept = () => true;

  function indexOf(sim: Simulation): CombatIndex {
    return new CombatIndex(sim.world, ctxOf(sim), terrainOf(sim));
  }

  it('orders by distance, then by ascending id, and leads with what nearest would pick', () => {
    const sim = mappedSim(1);
    const ids = [
      combatantAtNode(sim, 14, 10, P1, MILITARY_MODE.ATTACK), // dist 4
      combatantAtNode(sim, 8, 10, P1, MILITARY_MODE.ATTACK), // dist 2, the lower id of the pair
      combatantAtNode(sim, 12, 10, P1, MILITARY_MODE.ATTACK), // dist 2
      combatantAtNode(sim, 10, 11, P1, MILITARY_MODE.ATTACK), // dist 1 - the nearest
    ];
    const index = indexOf(sim);
    expect(index.nearestFew(10, 10, 0, 10, all, FEW, null, TAIL_RINGS)).toEqual([
      { entity: ids[3], distance: 1 },
      { entity: ids[1], distance: 2 },
      { entity: ids[2], distance: 2 },
      { entity: ids[0], distance: 4 },
    ]);
    expect(index.nearestFew(10, 10, 0, 10, all, FEW, null, TAIL_RINGS)[0]).toEqual(
      index.nearest(10, 10, 0, 10, all, null),
    );
  });

  it('truncates to `limit`, keeping the nearest', () => {
    const sim = mappedSim(1);
    const ids = [11, 12, 13, 14].map((x) => combatantAtNode(sim, x, 10, P1, MILITARY_MODE.ATTACK));
    expect(indexOf(sim).nearestFew(10, 10, 0, 10, all, 2, null, TAIL_RINGS)).toEqual([
      { entity: ids[0], distance: 1 },
      { entity: ids[1], distance: 2 },
    ]);
  });

  it('stops a few rings past the first hit instead of walking the whole band for alternatives', () => {
    // The bound that keeps a garrison's fan cheap: one raider at the door and one straggler far behind it
    // cost the near rings, not the house bow's whole reach.
    const sim = mappedSim(1);
    const door = combatantAtNode(sim, 11, 10, P1, MILITARY_MODE.ATTACK);
    const straggler = combatantAtNode(sim, 22, 10, P1, MILITARY_MODE.ATTACK);
    const index = indexOf(sim);
    expect(index.nearestFew(10, 10, 0, 29, all, FEW, null, TAIL_RINGS)).toEqual([
      { entity: door, distance: 1 },
    ]);
    // The straggler is still findable - it is the tail bound, not the band, that dropped it.
    expect(index.nearest(10, 10, 2, 29, all, null)).toEqual({ entity: straggler, distance: 12 });
  });

  it('lists a building once, at its nearest wall inside the band', () => {
    // The keep's walls run from the seeker's own node outward, so `minDist` cuts the row in two: the two
    // nearest walls are under the floor and must neither list the keep nor hide it.
    const sim = mappedSim(1);
    const keep = keepAtNode(sim, 10, 10, P1); // walls at distance 0, 1, 2 and 3
    const unit = combatantAtNode(sim, 10, 14, P1, MILITARY_MODE.ATTACK); // distance 4
    const index = indexOf(sim);
    expect(index.nearestFew(10, 10, 2, 10, all, FEW, null, TAIL_RINGS)).toEqual([
      { entity: keep, distance: 2 },
      { entity: unit, distance: 4 },
    ]);
    expect(index.nearest(10, 10, 2, 10, all, null)).toEqual({ entity: keep, distance: 2 });
  });

  it('returns everything the band holds when that is fewer than `limit`, and empty when it holds none', () => {
    const sim = mappedSim(1);
    const lone = combatantAtNode(sim, 12, 10, P1, MILITARY_MODE.ATTACK);
    const index = indexOf(sim);
    expect(index.nearestFew(10, 10, 0, 10, all, FEW, null, TAIL_RINGS)).toEqual([
      { entity: lone, distance: 2 },
    ]);
    expect(index.nearestFew(10, 10, 3, 10, all, FEW, null, TAIL_RINGS)).toEqual([]);
  });
});
