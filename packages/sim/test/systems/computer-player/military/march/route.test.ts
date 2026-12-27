import { describe, expect, it } from 'vitest';
import { Simulation } from '../../../../../src/index.js';
import { type HalfCellNode, nodeManhattan } from '../../../../../src/nav/halfcell.js';
import { findPath } from '../../../../../src/nav/pathfinding/index.js';
import type { TerrainGraph } from '../../../../../src/nav/terrain/index.js';
import {
  GATHER_STANDOFF_NODES,
  gatheringPoint,
} from '../../../../../src/systems/computer-player/military/march/route.js';
import { aiContent } from '../../../../fixtures/ai-content.js';
import { waterColumnMap } from '../../../../fixtures/terrain.js';
import { ctxOf, wallOver } from '../../support.js';

/** The map in cells, two nodes each, cut by a water column that ends in a ford at its foot. */
const MAP = { width: 100, height: 60, waterColumn: 58, fordRows: 6 };
const DOOR = { x: 20, y: 40 };
/** The objective's node: the straight line there crosses the water where a wave would gather. */
const OBJECTIVE = { x: 160, y: 40 };

/** The gathering point from {@link DOOR} to {@link OBJECTIVE} with `walls` standing. */
function gatherWith(walls: readonly { x: number; y: number }[]): {
  at: HalfCellNode;
  walkable: boolean;
  terrain: TerrainGraph;
} {
  const { width, height, waterColumn, fordRows } = MAP;
  const map = waterColumnMap(width, height, waterColumn, fordRows);
  const sim = new Simulation({ seed: 1, content: aiContent(), map });
  const { terrain } = sim;
  if (terrain === undefined) throw new Error('setup: no terrain');
  wallOver(sim, walls);
  const start = terrain.nodeAt(DOOR.x, DOOR.y);
  const objective = terrain.nodeAt(OBJECTIVE.x, OBJECTIVE.y);
  const at = gatheringPoint(sim.world, ctxOf(sim), terrain, start, objective, [], null);
  if (at === null) throw new Error('expected a gathering point');
  return { at, walkable: terrain.isWalkable(terrain.nodeAt(at.hx, at.hy)), terrain };
}

describe('gatheringPoint', () => {
  const body = [-1, 0, 1].flatMap((dx) =>
    [-1, 0, 1].map((dy) => ({ x: OBJECTIVE.x + dx, y: OBJECTIVE.y + dy })),
  );
  it.each([
    { covers: 'covers', walls: body },
    { covers: 'shuts in', walls: body.filter(({ x, y }) => x !== OBJECTIVE.x || y !== OBJECTIVE.y) },
  ])('lies on the walk round the water to a building whose body $covers the objective', ({ walls }) => {
    const { at, walkable } = gatherWith(walls);
    expect(walkable).toBe(true);
    const short = nodeManhattan(at, { hx: OBJECTIVE.x, hy: OBJECTIVE.y });
    expect(short).toBeGreaterThan(GATHER_STANDOFF_NODES);
    // The walk's own last node outside the standoff, a step or two short of it, past the ford.
    expect(short).toBeLessThanOrEqual(GATHER_STANDOFF_NODES + 2);
    expect(at.hx).toBeGreaterThan(2 * MAP.waterColumn);
  });

  it('lies on the walk to the objective itself while a man can stand there', () => {
    const { at, terrain } = gatherWith([]);
    const goal = { hx: OBJECTIVE.x, hy: OBJECTIVE.y };
    const walk = findPath(
      terrain,
      terrain.nodeAt(DOOR.x, DOOR.y),
      terrain.nodeAt(OBJECTIVE.x, OBJECTIVE.y),
    )?.map((node) => ({ hx: terrain.xOf(node), hy: terrain.yOf(node) }));
    expect(at).toEqual(walk?.findLast((node) => nodeManhattan(node, goal) > GATHER_STANDOFF_NODES));
  });

  it('lies on ground the men can stand on when no walk leads to the objective', () => {
    const ring: { x: number; y: number }[] = [];
    const REACH = 12;
    for (let d = -REACH; d <= REACH; d++)
      ring.push(
        { x: OBJECTIVE.x + d, y: OBJECTIVE.y - REACH },
        { x: OBJECTIVE.x + d, y: OBJECTIVE.y + REACH },
        { x: OBJECTIVE.x - REACH, y: OBJECTIVE.y + d },
        { x: OBJECTIVE.x + REACH, y: OBJECTIVE.y + d },
      );
    expect(gatherWith(ring).walkable).toBe(true);
  });
});
