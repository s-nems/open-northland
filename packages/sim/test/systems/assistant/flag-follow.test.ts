import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORK_FLAG_RADIUS,
  Owner,
  PlayerOrder,
  Position,
  ReplantMisses,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { nodeOfPosition, Simulation, type TerrainMap } from '../../../src/index.js';
import {
  FLAG_FOLLOW_CHECK_PERIOD_TICKS,
  FOLLOW_FLAG_BAND,
} from '../../../src/systems/assistant/flag-follow.js';
import { placing } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import {
  bindToFlag,
  GRASS,
  grassMap,
  makeWoodcutter,
  placeFellableTree,
  runTicks,
  VIKING,
  WATER,
} from '../settlers/drives/gatherer-flag/support.js';

const PLAYER = 0;
/** Tiles on row 0 sit at node 2x, so a tree at tile 25 stands 40 nodes from a flag at tile 5: past the
 *  default circle, inside one walk range. */
const FLAG_TILE = 5;
const FAR_TREE_TILE = 25;
/** Long enough for every gatherer's check to come round once. */
const CHECK_ROUND_TICKS = FLAG_FOLLOW_CHECK_PERIOD_TICKS + 1;

/** The fixture's home, placed as the owner's only building. */
const HOME = 2;
const OTHER_PLAYER = 1;

function setup(
  moveFlags: boolean,
  content = testContent(),
): { sim: Simulation; gatherer: Entity; flag: Entity; tree: Entity } {
  const sim = new Simulation({ seed: 1, content, map: grassMap(96, 8) });
  const gatherer = makeWoodcutter(sim, FLAG_TILE, 0);
  sim.world.add(gatherer, Owner, { player: PLAYER });
  const flag = bindToFlag(sim, gatherer, FLAG_TILE, 0, DEFAULT_WORK_FLAG_RADIUS);
  const tree = placeFellableTree(sim, FAR_TREE_TILE, 0);
  if (moveFlags) sim.enqueueSetup({ kind: 'setAssistantMoveFlags', player: PLAYER, enabled: true });
  return { sim, gatherer, flag, tree };
}

/** A grass half-cell map with a water wall on node columns `wallCols`, open below node row `fordRow`. */
function walledMap(width: number, height: number, wallCols: readonly number[], fordRow: number): TerrainMap {
  const typeIds = new Array(width * height).fill(GRASS);
  for (let hy = 0; hy < fordRow; hy++) for (const hx of wallCols) typeIds[hy * width + hx] = WATER;
  return { resolution: 'half-cell', width, height, typeIds };
}

function setupOn(map: TerrainMap): { sim: Simulation; flag: Entity } {
  const sim = new Simulation({ seed: 1, content: testContent(), map });
  const gatherer = makeWoodcutter(sim, FLAG_TILE, 0);
  sim.world.add(gatherer, Owner, { player: PLAYER });
  const flag = bindToFlag(sim, gatherer, FLAG_TILE, 0, DEFAULT_WORK_FLAG_RADIUS);
  sim.enqueueSetup({ kind: 'setAssistantMoveFlags', player: PLAYER, enabled: true });
  return { sim, flag };
}

function nodeOf(sim: Simulation, e: Entity): { hx: number; hy: number } {
  const p = sim.world.get(e, Position);
  return nodeOfPosition(p.x, p.y);
}

function nodeDistance(a: { hx: number; hy: number }, b: { hx: number; hy: number }): number {
  return Math.abs(a.hx - b.hx) + Math.abs(a.hy - b.hy);
}

describe('assistant flag follow', () => {
  it('leaves a worked-out flag where the player put it while the switch is off', () => {
    const { sim, flag } = setup(false);
    const before = nodeOf(sim, flag);
    runTicks(sim, CHECK_ROUND_TICKS);
    expect(nodeOf(sim, flag)).toEqual(before);
    expect(sim.assistantMovesFlags(PLAYER)).toBe(false);
  });

  it('moves a worked-out flag beside the nearest resource the gatherer can work, once switched on', () => {
    const { sim, flag, tree } = setup(true);
    const before = nodeOf(sim, flag);
    expect(runTicks(sim, CHECK_ROUND_TICKS)).toEqual([]);
    expect(sim.assistantMovesFlags(PLAYER)).toBe(true);
    const after = nodeOf(sim, flag);
    expect(after).not.toEqual(before);
    const distance = nodeDistance(after, nodeOf(sim, tree));
    expect(distance).toBeGreaterThanOrEqual(FOLLOW_FLAG_BAND.min);
    expect(distance).toBeLessThanOrEqual(FOLLOW_FLAG_BAND.max);
  });

  it('leaves a flag alone while a resource of his goods stands within the band', () => {
    const { sim, flag } = setup(true);
    placeFellableTree(sim, FLAG_TILE + 3, 0);
    const before = nodeOf(sim, flag);
    runTicks(sim, CHECK_ROUND_TICKS);
    expect(nodeOf(sim, flag)).toEqual(before);
  });

  it('counts a miss and keeps the flag when no resource of his goods is left', () => {
    const { sim, gatherer, flag, tree } = setup(true);
    sim.world.destroy(tree);
    const before = nodeOf(sim, flag);
    runTicks(sim, CHECK_ROUND_TICKS);
    expect(nodeOf(sim, flag)).toEqual(before);
    expect(sim.world.get(gatherer, ReplantMisses)).toEqual({ ...before, misses: 1 });
  });

  it('passes over a tree across a river whose ford makes the walk to it a long detour', () => {
    // The wall stands between the flag (node 10) and a tree 60 nodes (30 tiles) east; its ford opens 290
    // rows down, past the walk budget.
    const { sim, flag } = setupOn(walledMap(140, 300, [60, 61], 290));
    placeFellableTree(sim, 35, 0);
    const nearSide = placeFellableTree(sim, FLAG_TILE, 35); // 70 nodes south, on the flag's bank
    runTicks(sim, CHECK_ROUND_TICKS);
    expect(nodeDistance(nodeOf(sim, flag), nodeOf(sim, nearSide))).toBeLessThanOrEqual(FOLLOW_FLAG_BAND.max);
  });

  it("follows the resource nearest the owner's building nearest on foot", () => {
    // The east building stands nearer as the crow flies, behind a wall whose ford opens 50 rows down.
    const { sim, flag } = setupOn(walledMap(96, 90, [70, 71], 50));
    placeFellableTree(sim, 30, 0); // beside the east building
    const bySouth = placeFellableTree(sim, FLAG_TILE, 30); // beside the south building
    for (const [x, y] of [
      [78, 4],
      [10, 80],
    ] as const) {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        ...placing(sim.content, HOME, VIKING),
        x,
        y,
        owner: PLAYER,
        force: true,
      });
    }
    runTicks(sim, CHECK_ROUND_TICKS);
    expect(nodeDistance(nodeOf(sim, flag), nodeOf(sim, bySouth))).toBeLessThanOrEqual(FOLLOW_FLAG_BAND.max);
  });

  it("leaves another player's flags alone while his own switch is off", () => {
    const { sim, flag } = setup(true);
    const neighbour = makeWoodcutter(sim, FLAG_TILE, 2);
    sim.world.add(neighbour, Owner, { player: OTHER_PLAYER });
    const neighbourFlag = bindToFlag(sim, neighbour, FLAG_TILE, 2, DEFAULT_WORK_FLAG_RADIUS);
    const before = [nodeOf(sim, flag), nodeOf(sim, neighbourFlag)];
    runTicks(sim, CHECK_ROUND_TICKS);
    expect(nodeOf(sim, flag)).not.toEqual(before[0]);
    expect(nodeOf(sim, neighbourFlag)).toEqual(before[1]);
  });

  it("never cuts a walk another system owns, such as the player's move order", () => {
    const { sim, gatherer, flag } = setup(true);
    sim.enqueueSetup({ kind: 'moveUnit', entity: gatherer, x: 90, y: 4 });
    const before = nodeOf(sim, flag);
    runTicks(sim, CHECK_ROUND_TICKS);
    expect(sim.world.has(gatherer, PlayerOrder)).toBe(true);
    expect(nodeOf(sim, flag)).toEqual(before);
  });
});
