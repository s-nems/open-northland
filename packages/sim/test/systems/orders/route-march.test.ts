import type { RouteEnd } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  MealBreak,
  MealBreakRetry,
  missionRecords,
  ownerOf,
  Person,
  PlayerOrder,
  Position,
  RouteMarch,
  RouteWalked,
  SettlerNeeds,
} from '../../../src/components/index.js';
import { ONE } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { playerCommand, type Simulation } from '../../../src/index.js';
import { type HalfCellNode, hexDistance, nodeOfPosition } from '../../../src/nav/halfcell.js';
import { ROUTE_POINT_REACH } from '../../../src/systems/orders/route-march.js';
import { waterColumnMap } from '../../fixtures/terrain.js';
import {
  firingMission,
  firingSim,
  LOAD_PASS,
  missionSim,
  PASS_TICKS,
  roundTrip,
  SOLDIER,
  spawn,
} from '../missions/support.js';

const OWNER = 2;
const GROUP = 55;
/** Three points far enough apart that none lies within reach of another. */
const START = { hx: 8, hy: 8 };
const CORNER = { hx: 36, hy: 8 };
const END = { hx: 36, hy: 36 };
const ROUTE = [START, CORNER, END];
/** Off the route, out of reach of its first point. */
const CAMP = { hx: 8, hy: 30 };
/** Long enough to walk the whole of {@link ROUTE} once. */
const WALK_TICKS = 2000;
/** Two points this far apart lie within each other's reach. */
const CLOSE_POINTS = 4;
const CLOSE_TICKS = 400;
/** The water column of {@link BANKS_MAP}, in cells, and a point on each of its banks. */
const MAP_CELLS = 24;
const WATER_COLUMN = 12;
const NEAR_BANK = { hx: 8, hy: 30 };
const FAR_BANK = { hx: 40, hy: 8 };

function march(atEnd: RouteEnd, points: readonly HalfCellNode[] = ROUTE, reverse = false, peaceful = false) {
  return { opcode: 'SendHumanAlongRoute', humanId: GROUP, points, reverse, atEnd, peaceful } as const;
}

function nodeOf(sim: Simulation, e: Entity): HalfCellNode {
  const at = sim.world.get(e, Position);
  return nodeOfPosition(at.x, at.y);
}

function membersOf(sim: Simulation): Entity[] {
  return [...sim.world.query(Person)].filter((e) => ownerOf(sim.world, e) === OWNER);
}

function onlyMember(sim: Simulation): Entity {
  const [e] = membersOf(sim);
  if (e === undefined) throw new Error('no settler');
  return e;
}

/** Step `sim` up to `ticks` and list the points `e` set out for, each once as he turned to it. */
function legsWalked(sim: Simulation, e: Entity, ticks: number, until: () => boolean = () => false): number[] {
  const legs: number[] = [];
  for (let tick = 0; tick < ticks && !until(); tick++) {
    const next = sim.world.tryGet(e, RouteMarch)?.next;
    if (next !== undefined && legs.at(-1) !== next) legs.push(next);
    sim.step();
  }
  return legs;
}

describe('a march along a route', () => {
  it('walks the points in order and holds the last', () => {
    const sim = firingSim([march('stay')]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: CAMP });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    const legs = legsWalked(sim, e, WALK_TICKS, () => !sim.world.has(e, RouteMarch));
    expect(legs).toEqual([0, 1, 2]);
    expect(hexDistance(nodeOf(sim, e), END)).toBeLessThanOrEqual(ROUTE_POINT_REACH);
    expect(sim.world.get(e, RouteWalked).points).toEqual(ROUTE);
  });

  it('walks from the last point back when the line reverses it', () => {
    const sim = firingSim([march('stay', ROUTE, true)]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: END });
    sim.run(LOAD_PASS);
    expect(sim.world.get(onlyMember(sim), RouteMarch).points).toEqual([END, CORNER, START]);
  });

  it('goes round again from the first point on a loop, and turns back on a route walked both ways', () => {
    const turns = (atEnd: RouteEnd): number[] => {
      const sim = firingSim([march(atEnd)]);
      spawn(sim, { player: OWNER, missionId: GROUP, at: CAMP });
      sim.run(LOAD_PASS);
      const e = onlyMember(sim);
      const legs = legsWalked(sim, e, 2 * WALK_TICKS);
      return legs.slice(0, 5);
    };
    expect(turns('loop')).toEqual([0, 1, 2, 0, 1]);
    expect(turns('backAndForth')).toEqual([0, 1, 2, 1, 0]);
  });

  it('marches a fighter on an attack-move and walks a civilian, and walks both on a peaceful march', () => {
    const attackMoves = (peaceful: boolean): boolean[] => {
      const sim = firingSim([march('stay', ROUTE, false, peaceful)]);
      spawn(sim, { player: OWNER, missionId: GROUP, job: SOLDIER, at: START });
      spawn(sim, { player: OWNER, missionId: GROUP, at: START });
      sim.run(LOAD_PASS);
      return membersOf(sim)
        .map((e) => sim.world.get(e, PlayerOrder).attackMove !== undefined)
        .sort();
    };
    expect(attackMoves(false)).toEqual([false, true]);
    expect(attackMoves(true)).toEqual([false, false]);
  });

  it('passes by a point it finds no way to', () => {
    const map = waterColumnMap(MAP_CELLS, MAP_CELLS, WATER_COLUMN);
    const sim = firingSim([march('stay', [START, FAR_BANK, NEAR_BANK])], undefined, map);
    spawn(sim, { player: OWNER, missionId: GROUP, at: START });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    legsWalked(sim, e, WALK_TICKS, () => !sim.world.has(e, RouteMarch));
    expect(hexDistance(nodeOf(sim, e), NEAR_BANK)).toBeLessThanOrEqual(ROUTE_POINT_REACH);
    expect(sim.world.has(e, RouteWalked)).toBe(true);
  });

  it('leaves a man on the march where he is when the line runs again, and starts the men it adds', () => {
    const sim = firingSim([march('stay'), { opcode: 'ActivateMission', missionIndex: 0 }]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: START });
    sim.run(LOAD_PASS);
    const first = onlyMember(sim);
    legsWalked(sim, first, WALK_TICKS, () => sim.world.tryGet(first, RouteMarch)?.next === 2);
    spawn(sim, { player: OWNER, missionId: GROUP, at: START });
    sim.run(2 * PASS_TICKS);
    const added = membersOf(sim).find((e) => e !== first);
    if (added === undefined) throw new Error('no second settler');
    expect(sim.world.get(first, RouteMarch).next).toBe(2);
    expect(sim.world.get(added, RouteMarch).next).toBeLessThan(2);
    // Each holds a place of his own at the end.
    expect(sim.world.get(added, RouteMarch).stand).not.toEqual(sim.world.get(first, RouteMarch).stand);
  });

  it('leaves a man who walked the route at its end when the line runs again', () => {
    const sim = firingSim([march('stay'), { opcode: 'ActivateMission', missionIndex: 0 }]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: START });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    legsWalked(sim, e, WALK_TICKS, () => sim.world.has(e, RouteWalked));
    // An idle man drifts, so the line may walk him back to his place, but never round the route again.
    const legs = legsWalked(sim, e, 2 * PASS_TICKS);
    expect(legs.filter((next) => next !== ROUTE.length - 1)).toEqual([]);
  });

  it('starts a man on the march again when a line sends him with another peaceful, and not on the same line', () => {
    /** Within this of the last point, a man has passed the corner and walks the last leg. */
    const lastLegHalf = hexDistance(CORNER, END) / 2;
    const legsAfter = (peaceful: boolean): number[] => {
      const nearEnd = { opcode: 'FindPosByHumans', humanId: GROUP, point: END, range: lastLegHalf } as const;
      const again = { ...firingMission([march('stay', ROUTE, false, peaceful)]), goals: [nearEnd] };
      const sim = missionSim([firingMission([march('stay')]), again]);
      spawn(sim, { player: OWNER, missionId: GROUP, at: START });
      sim.run(LOAD_PASS);
      const e = onlyMember(sim);
      legsWalked(sim, e, WALK_TICKS, () => hexDistance(nodeOf(sim, e), END) <= lastLegHalf);
      const legs = legsWalked(sim, e, PASS_TICKS);
      expect(missionRecords(sim.world)[1]?.fireCount).toBe(1);
      return legs;
    };
    expect(legsAfter(false)).toEqual([ROUTE.length - 1]);
    expect(legsAfter(true)).toEqual([ROUTE.length - 1, 0]);
  });

  it('goes on round a loop with a point no way leads to', () => {
    const map = waterColumnMap(MAP_CELLS, MAP_CELLS, WATER_COLUMN);
    const sim = firingSim([march('loop', [START, NEAR_BANK, FAR_BANK])], undefined, map);
    spawn(sim, { player: OWNER, missionId: GROUP, at: START });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    const legs = legsWalked(sim, e, WALK_TICKS);
    expect(sim.world.has(e, RouteMarch)).toBe(true);
    // He stands on the first point: each round sets out for the far bank, gives it up and walks the two
    // points he can reach.
    expect(legs.slice(0, 7)).toEqual([1, 2, 0, 1, 2, 0, 1]);
  });

  it('walks each leg out between points closer together than their reach', () => {
    const near = { hx: START.hx + CLOSE_POINTS, hy: START.hy };
    const sim = firingSim([march('loop', [START, near])]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: CAMP });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    legsWalked(sim, e, WALK_TICKS, () => hexDistance(nodeOf(sim, e), START) <= ROUTE_POINT_REACH);
    const turns = legsWalked(sim, e, CLOSE_TICKS).length;
    // A turn per tick would count every tick; a leg of a few nodes takes many.
    expect(turns).toBeGreaterThan(1);
    expect(turns).toBeLessThan(CLOSE_TICKS / CLOSE_POINTS);
  });

  it('lets a hungry man on a loop walk his leg out and eat before the next', () => {
    const sim = firingSim([march('loop')]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: CAMP });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    sim.world.mut(e, SettlerNeeds).hunger = ONE;
    let ate = false;
    for (let tick = 0; tick < WALK_TICKS && !ate; tick++) {
      sim.step();
      // A break that finds no meal is put off within its tick.
      ate = sim.world.has(e, MealBreak) || sim.world.has(e, MealBreakRetry);
    }
    expect(ate).toBe(true);
    expect(sim.world.has(e, RouteMarch)).toBe(true);
  });

  it('ends on an order queued behind its leg, which then runs', () => {
    const sim = firingSim([march('loop')]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: CAMP });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    sim.enqueue(playerCommand(OWNER, { kind: 'moveUnit', entity: e, x: CAMP.hx, y: CAMP.hy, queued: true }));
    sim.run(WALK_TICKS);
    expect(sim.world.has(e, RouteMarch)).toBe(false);
    expect(hexDistance(nodeOf(sim, e), CAMP)).toBeLessThanOrEqual(1);
  });

  it('ends when another order takes the man', () => {
    const sim = firingSim([march('loop')]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: START });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    sim.enqueue(playerCommand(OWNER, { kind: 'moveUnit', entity: e, x: START.hx, y: START.hy }));
    sim.run(2);
    expect(sim.world.has(e, RouteMarch)).toBe(false);
  });

  it('goes on after a save is loaded', () => {
    const sim = firingSim([march('stay')]);
    spawn(sim, { player: OWNER, missionId: GROUP, at: START });
    sim.run(LOAD_PASS);
    const e = onlyMember(sim);
    legsWalked(sim, e, WALK_TICKS, () => sim.world.tryGet(e, RouteMarch)?.next === 1);
    const loaded = roundTrip(sim);
    expect(loaded.world.get(e, RouteMarch)).toEqual(sim.world.get(e, RouteMarch));
  });
});
