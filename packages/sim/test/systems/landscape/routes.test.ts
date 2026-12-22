import { describe, expect, it } from 'vitest';
import {
  DeliveryFlag,
  KilledBy,
  MoveGoal,
  PathFollow,
  PathRequest,
  PathRoute,
  Position,
  Stockpile,
  Stranded,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, positionOfNode, Simulation, type TerrainMap } from '../../../src/index.js';
import { hexDistance, nodeOfPosition } from '../../../src/nav/halfcell.js';
import { placeCarcass } from '../../../src/systems/economy/carcasses.js';
import { createGroundGoods } from '../../../src/systems/economy/ground-goods.js';
import { dynamicBlockOverlay, vehicleFootprintNodes } from '../../../src/systems/footprint/index.js';
import { invalidateRoutesThrough } from '../../../src/systems/landscape/routes.js';
import type { MissionPass } from '../../../src/systems/missions/pass.js';
import { setRandomChest } from '../../../src/systems/missions/results/chests.js';
import {
  editScriptedLandscape,
  settleLandscapePass,
} from '../../../src/systems/missions/results/landscape.js';
import { pathfindingSystem } from '../../../src/systems/movement/routing.js';
import { createVehicle } from '../../../src/systems/vehicles/index.js';
import { ctxOf } from '../../fixtures/context.js';
import { settlerAt } from '../../fixtures/settler.js';
import { routeOf, stopAt } from '../../fixtures/waypoints.js';
import { houseContent } from '../missions/support.js';
import { fresh, map, POINT, terrainOf, WALL } from './support.js';

function passOf(sim: Simulation): MissionPass {
  return {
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
}

const WOODEN_CHEST = 85;
const CATAPULT = 5;
const MEAT = 21;
const SKIN_ATOMIC = 33;
/** The random-chest mask bit that always draws the tower chest. */
const TOWER_CHEST_MASK = 2;

/** The landscape fixture with a one-cell wooden chest type beside its wall. */
function chestSim(): Simulation {
  const base = map();
  if (base.landscapes === undefined) throw new Error('landscape fixture');
  const withChest: TerrainMap = {
    ...base,
    landscapes: {
      ...base.landscapes,
      types: [
        ...base.landscapes.types,
        {
          typeId: WOODEN_CHEST,
          walk: [{ dx: 0, dy: 0 }],
          build: [{ dx: 0, dy: 0 }],
          groups: [],
          chest: { kind: 'wooden', gfxIndex: 845 },
        },
      ],
    },
  };
  return new Simulation({ seed: 1, content: houseContent(), map: withChest });
}

/** A walker on its route from (4,4) to (5,6). */
function walking(sim: Simulation) {
  const terrain = terrainOf(sim);
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(4, 4));
  sim.world.add(e, MoveGoal, { cell: terrain.nodeAt(5, 6) });
  sim.world.add(e, PathRequest, { start: terrain.nodeAt(4, 4), goal: terrain.nodeAt(5, 6), failed: false });
  pathfindingSystem(sim.world, ctxOf(sim));
  return e;
}

describe('script landscape route invalidation', () => {
  it('queues a replacement for an in-flight path crossing a new script blocker', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    const e = sim.world.create();
    sim.world.add(e, Position, positionOfNode(4, 8));
    sim.world.add(e, MoveGoal, { cell: terrain.nodeAt(12, 8) });
    sim.world.add(e, PathRoute, routeOf(terrain, [stopAt(terrain, 8, 8), stopAt(terrain, 12, 8)]));
    sim.world.add(e, PathFollow, { index: 0, legElapsed: 0, legCost: 0 });
    invalidateRoutesThrough(sim.world, terrain, new Set([terrain.nodeAt(8, 8)]));
    expect(sim.world.has(e, PathFollow)).toBe(false);
    expect(sim.world.get(e, PathRequest)).toEqual({
      start: terrain.nodeAt(4, 8),
      goal: terrain.nodeAt(12, 8),
      failed: false,
    });
  });

  it('faces a walker without a turn heading toward the node it turns back to', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    const left = stopAt(terrain, 4, 8);
    const ahead = stopAt(terrain, 8, 8);
    const leftAt = positionOfNode(4, 8);
    const aheadAt = positionOfNode(8, 8);
    const e = sim.world.create();
    sim.world.add(e, Position, { x: fx.add(leftAt.x, fx.fromFloat(0.5)), y: leftAt.y });
    sim.world.add(e, MoveGoal, { cell: terrain.nodeAt(12, 8) });
    sim.world.add(e, PathRoute, routeOf(terrain, [left, ahead, stopAt(terrain, 12, 8)]));
    sim.world.add(e, PathFollow, {
      index: 1,
      legElapsed: 0,
      legCost: 0,
      towardX: aheadAt.x,
      towardY: aheadAt.y,
    });
    invalidateRoutesThrough(sim.world, terrain, new Set([ahead]));
    expect(sim.world.get(e, PathRoute).nodes).toEqual([left]);
    expect(sim.world.get(e, PathFollow)).toMatchObject({ index: 0, towardX: leftAt.x, towardY: leftAt.y });
  });

  it('requeues a diagonal whose endpoints remain free when its midpoint flanks close', () => {
    const source = map();
    const sim = new Simulation({
      seed: 1,
      content: houseContent(),
      map: {
        ...source,
        landscapes: {
          types: [WALL],
          placements: [{ id: 0, typeId: 1, hx: 4, hy: 5, level: 0 }],
        },
      },
    });
    const terrain = terrainOf(sim);
    const start = terrain.nodeAt(4, 4);
    const goal = terrain.nodeAt(5, 6);
    const e = sim.world.create();
    sim.world.add(e, Position, positionOfNode(4, 4));
    sim.world.add(e, MoveGoal, { cell: goal });
    sim.world.add(
      e,
      PathRoute,
      routeOf(terrain, [stopAt(terrain, 4, 4), stopAt(terrain, 4, 5), stopAt(terrain, 5, 6)]),
    );
    sim.world.add(e, PathFollow, { index: 1, legElapsed: 0, legCost: 0 });
    const blocked = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    expect(blocked.has(start)).toBe(false);
    expect(blocked.has(goal)).toBe(false);
    expect(terrain.steps(start, blocked).some((step) => step.node === goal)).toBe(false);
    invalidateRoutesThrough(sim.world, terrain, new Set([terrain.nodeAt(4, 5), terrain.nodeAt(5, 5)]));
    expect(sim.world.get(e, PathRoute).nodes.at(-1)).toBe(terrainOf(sim).nodeAt(4, 4));
    expect(sim.world.get(e, PathRequest)).toEqual({ start, goal, failed: false, retainRoute: true });
  });

  it('preserves active paths when decoration changes no effective walk blockers', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    const e = sim.world.create();
    sim.world.add(e, Position, positionOfNode(4, 4));
    sim.world.add(e, MoveGoal, { cell: terrainOf(sim).nodeAt(5, 6) });
    sim.world.add(
      e,
      PathRoute,
      routeOf(terrain, [stopAt(terrain, 4, 4), stopAt(terrain, 4, 5), stopAt(terrain, 5, 6)]),
    );
    sim.world.add(e, PathFollow, { index: 1, legElapsed: 0, legCost: 0 });
    editScriptedLandscape(passOf(sim), 0, {
      opcode: 'SetLandscape',
      point: { hx: 6, hy: 5 },
      landscape: 2,
      level: 1,
      flag: false,
    });
    expect(sim.world.has(e, PathFollow)).toBe(true);
    expect(sim.world.has(e, PathRequest)).toBe(false);
    expect(sim.landscapeEdits().added).toHaveLength(1);
    editScriptedLandscape(passOf(sim), 0, {
      opcode: 'SetLandscape',
      point: { hx: 4, hy: 5 },
      landscape: 1,
      level: 1,
      flag: false,
    });
    expect(sim.world.get(e, PathRoute).nodes.at(-1)).toBe(terrainOf(sim).nodeAt(4, 4));
    expect(sim.world.has(e, PathRequest)).toBe(true);
  });

  it('clears the plain area removal one ring short of its range, the group removals not', () => {
    // The fixture has the wall at POINT (id 0) and the smoke placement (id 1) some points away.
    const spacing = hexDistance(POINT, { hx: 5, hy: 5 });
    const short = fresh();
    editScriptedLandscape(passOf(short), 0, {
      opcode: 'RemoveLandscapesInArea',
      point: POINT,
      range: spacing,
    });
    expect(short.landscapeEdits().removed).toEqual([0]);
    const full = fresh();
    editScriptedLandscape(passOf(full), 0, {
      opcode: 'RemoveLandscapesInArea',
      point: POINT,
      range: spacing + 1,
    });
    expect(full.landscapeEdits().removed).toEqual([0, 1]);
    const group = fresh();
    editScriptedLandscape(passOf(group), 0, {
      opcode: 'RemoveFXSmokeLandscapeInArea',
      point: POINT,
      range: spacing,
    });
    expect(group.landscapeEdits().removed).toEqual([1]);
  });

  it.each(['RemoveLandscapesInArea', 'SetLandscape'] as const)(
    'reports off-map %s without mutating the world',
    (opcode) => {
      const sim = fresh();
      const pass = passOf(sim);
      const failures: string[] = [];
      const version = sim.world.mutationVersion;
      editScriptedLandscape({ ...pass, reportFailed: (_, failed) => failures.push(failed) }, 0, {
        opcode,
        point: { hx: -1, hy: POINT.hy },
        range: 1e9,
        flag: true,
        landscape: 1,
        level: 0,
      });
      expect(failures).toEqual([opcode]);
      expect(sim.world.mutationVersion).toBe(version);
    },
  );

  it('sends routes back to the planner when a script chest closes open ground', () => {
    const sim = chestSim();
    const e = walking(sim);
    setRandomChest(passOf(sim), 0, {
      opcode: 'SetRandomChestOnPosition',
      amount: TOWER_CHEST_MASK,
      point: { hx: 4, hy: 5 },
    });
    expect(sim.landscapeEdits().added).toHaveLength(1);
    expect(sim.world.get(e, PathRoute).nodes.at(-1)).toBe(terrainOf(sim).nodeAt(4, 4));
    expect(sim.world.has(e, PathRequest)).toBe(true);
  });

  it('moves a settler off the ground a script landscape closes under him', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    const settler = settlerAt(sim, { jobType: null, position: positionOfNode(4, 5) });
    editScriptedLandscape(passOf(sim), 0, {
      opcode: 'SetLandscape',
      point: { hx: 4, hy: 5 },
      landscape: 1,
      level: 1,
      flag: false,
    });
    const blocked = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    expect(blocked.has(terrain.nodeAt(4, 5))).toBe(true);
    const at = sim.world.get(settler, Position);
    const node = nodeOfPosition(at.x, at.y);
    expect(blocked.has(terrain.nodeAt(node.hx, node.hy))).toBe(false);
  });

  it('moves the goods, work flag, catapult and carcass off the ground a script landscape closes', () => {
    const sim = fresh();
    const terrain = terrainOf(sim);
    const ctx = ctxOf(sim);
    const at = { x: 4, y: 5 };
    createGroundGoods(sim.world, { goodType: 1, amount: 2, ...at });
    const flag = sim.world.create();
    sim.world.add(flag, Position, positionOfNode(at.x, at.y));
    sim.world.add(flag, DeliveryFlag, {});
    const catapult = createVehicle(sim.world, ctx, { vehicleType: CATAPULT, tribe: 1, ...at });
    if (catapult === null) throw new Error('setup: no catapult in the content');
    placeCarcass(sim.world, sim.content, at.x, at.y, {
      resource: { goodType: MEAT, remaining: 2, harvestAtomic: SKIN_ATOMIC },
      layers: [],
      killedBy: settlerAt(sim, { jobType: null, position: positionOfNode(0, 0) }),
    });

    editScriptedLandscape(passOf(sim), 0, {
      opcode: 'SetLandscape',
      point: { hx: at.x, hy: at.y },
      landscape: 1,
      level: 1,
      flag: true,
    });
    const blocked = dynamicBlockOverlay(sim.world, ctxOf(sim), terrain);
    expect(blocked.has(terrain.nodeAt(at.x, at.y))).toBe(true);
    const nodeOf = (e: Entity) => {
      const p = sim.world.get(e, Position);
      const { hx, hy } = nodeOfPosition(p.x, p.y);
      return terrain.nodeAt(hx, hy);
    };
    const heaps = [...sim.world.query(Stockpile, Position)];
    const carcasses = [...sim.world.query(KilledBy, Position)];
    expect([heaps.length, carcasses.length]).toEqual([1, 1]);
    const covered = {
      heap: heaps.map(nodeOf),
      flag: [nodeOf(flag)],
      catapult: vehicleFootprintNodes(sim.world, sim.content, terrain, catapult),
      carcass: carcasses.map(nodeOf),
    };
    for (const [what, nodes] of Object.entries(covered))
      expect(
        nodes.filter((node) => blocked.has(node)),
        what,
      ).toEqual([]);
    expect(sim.world.verifyCaches()).toEqual([]);
  });

  it('lets a stranded settler retry once a pass leaves a cleared cell open, not when it lays it back', () => {
    const sim = chestSim();
    const lost = sim.world.create();
    const terrain = terrainOf(sim);
    const goal = terrain.nodeAt(9, 8);
    sim.world.add(lost, Position, positionOfNode(4, 4));
    sim.world.add(lost, MoveGoal, { cell: goal });
    sim.world.add(lost, PathRequest, { start: terrain.nodeAt(4, 4), goal, failed: false });
    pathfindingSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(lost, PathRequest).failed).toBe(true);
    sim.world.add(lost, Stranded, { retryAt: 1000 });
    // The pressure plate: removed and laid again, so nothing stays open.
    const plate = passOf(sim);
    editScriptedLandscape(plate, 0, { opcode: 'RemoveLandscape', point: POINT });
    editScriptedLandscape(plate, 0, {
      opcode: 'SetLandscape',
      point: POINT,
      landscape: 1,
      level: 1,
      flag: false,
    });
    settleLandscapePass(plate);
    expect(sim.world.has(lost, Stranded)).toBe(true);
    expect(sim.world.get(lost, PathRequest).failed).toBe(true);
    // The tribute: the two-cell wall goes and a one-cell chest takes its point, so a cell stays open.
    const tribute = passOf(sim);
    editScriptedLandscape(tribute, 0, { opcode: 'RemoveLandscape', point: POINT });
    setRandomChest(tribute, 0, {
      opcode: 'SetRandomChestOnPosition',
      amount: TOWER_CHEST_MASK,
      point: POINT,
    });
    settleLandscapePass(tribute);
    expect(sim.world.has(lost, Stranded)).toBe(false);
    expect(sim.world.get(lost, PathRequest).failed).toBe(false);
    pathfindingSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(lost, PathFollow)).toBe(true);
  });
});
