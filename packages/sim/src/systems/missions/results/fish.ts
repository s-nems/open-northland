import { FishSwarm, Position } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import {
  forEachRingNode,
  type HalfCellNode,
  hexDistance,
  latticeDistanceBounds,
  nodeOfPosition,
} from '../../../nav/halfcell.js';
import type { TerrainGraph } from '../../../nav/terrain/index.js';
import { addFishSwarms, MAX_FISH_PER_SWARM } from '../../economy/fish.js';
import { fishSwarmsNearNode } from '../../spatial/fish.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';

/** The most swarms a world holds for a line to lay a new one: as many as a terrain document lists. */
export const MAX_FISH_SWARMS = 500;

type FishOp = Extract<MissionResultOp, { opcode: 'AddFishInArea' | 'RemoveFishInArea' }>;

/**
 * Our line: `amount` fish into the water of the area, as the terrain's own swarms hold them, so a fisher
 * fishes them alike. The swarms already in the area fill first, in id order, each up to its 30; the rest
 * lays new swarms on the area's water nodes without one, nearest the area's node first, each of up to
 * 30, while the world holds fewer than {@link MAX_FISH_SWARMS}. Land nodes take nothing; what finds no
 * room is lost. The walk stops once every fish has a place.
 */
export function addFishInArea(
  pass: MissionPass,
  mission: number,
  op: Extract<FishOp, { opcode: 'AddFishInArea' }>,
): void {
  const terrain = pass.ctx.terrain;
  if (terrain === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const { world } = pass;
  // Rings off the map hold no node, so a far-off point or a map-wide range walks at most the map.
  const { nearest, farthest } = latticeDistanceBounds(op.point, terrain.width, terrain.height);
  const reach = Math.min(op.range, farthest);
  let left = op.amount;
  const taken = new Set<number>();
  for (const e of swarmsInArea(world, op.point, reach)) {
    const at = swarmNode(world, e);
    taken.add(terrain.nodeAt(at.hx, at.hy));
    const count = world.get(e, FishSwarm).count;
    if (left <= 0 || count >= MAX_FISH_PER_SWARM) continue;
    const added = Math.min(left, MAX_FISH_PER_SWARM - count);
    world.mut(e, FishSwarm).count = count + added;
    left -= added;
  }
  const lay = (hx: number, hy: number): boolean => {
    if (world.count(FishSwarm) >= MAX_FISH_SWARMS) return false;
    const node = terrain.nodeAt(hx, hy);
    if (taken.has(node) || !terrain.isWater(node)) return true;
    const count = Math.min(left, MAX_FISH_PER_SWARM);
    addFishSwarms(world, terrain, [{ hx, hy, count }]);
    left -= count;
    return left > 0;
  };
  for (let ring = nearest; ring <= reach && left > 0; ring++) {
    if (!forEachRingNode(op.point, ring, terrain.width, terrain.height, lay)) return;
  }
}

/**
 * Our line: every swarm in the area is fished out, as a fisher leaves an emptied one: it stays, and
 * grows again only when a full swarm on its water feeds it.
 */
export function removeFishInArea(
  pass: MissionPass,
  mission: number,
  op: Extract<FishOp, { opcode: 'RemoveFishInArea' }>,
): void {
  const terrain = pass.ctx.terrain;
  if (terrain === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const { world } = pass;
  for (const e of swarmsInArea(world, op.point, reachOf(terrain, op.point, op.range))) {
    if (world.get(e, FishSwarm).count > 0) world.mut(e, FishSwarm).count = 0;
  }
}

/** The area's range, cut to the farthest node of the map so a whole-map range walks the map once. */
function reachOf(terrain: TerrainGraph, point: HalfCellNode, range: number): number {
  return Math.min(range, latticeDistanceBounds(point, terrain.width, terrain.height).farthest);
}

/** The swarms within `reach` map points of `point`, ascending by id. */
function swarmsInArea(world: World, point: HalfCellNode, reach: number): Entity[] {
  return fishSwarmsNearNode(world, point.hx, point.hy, reach).filter(
    (e) => hexDistance(swarmNode(world, e), point) <= reach,
  );
}

function swarmNode(world: World, e: Entity): HalfCellNode {
  const at = world.get(e, Position);
  return nodeOfPosition(at.x, at.y);
}
