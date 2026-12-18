import { Anger, Frightened, StayPoint, WildHabitat } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { HalfCellNode } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { stopAtNextNode } from '../movement/nav-state.js';
import { hexNodeDistance } from '../spatial/metric.js';

/** The ground a script keeps a wild animal on: within `range` map points of `centre`, its birth point. */
export interface Leash {
  readonly centre: NodeId;
  readonly range: number;
}

export function leashOf(world: World, e: Entity): Leash | undefined {
  const habitat = world.tryGet(e, WildHabitat);
  if (habitat?.leash === undefined) return undefined;
  return { centre: habitat.birth, range: habitat.leash };
}

/** Whether `node` lies on the leash's ground; every node does without one. */
export function insideLeash(terrain: TerrainGraph, leash: Leash | undefined, node: NodeId): boolean {
  return leash === undefined || hexNodeDistance(terrain, node, leash.centre) <= leash.range;
}

/**
 * Keep the wild animal `e` within `range` map points of `point` from now on: its birth, stay and work-center
 * points move there, the range bounds its roaming in place of its species' own, and it decides again at once.
 * A grazing walk is cut at its next map point; a fight or a flight runs on, and the animal comes back after.
 * A claimed animal, which roams no more, is left as it is.
 */
export function leashAnimal(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  point: HalfCellNode,
  range: number,
): void {
  if (!world.has(e, WildHabitat)) return;
  const anchor = terrain.nodeAtClamped(point.hx, point.hy);
  const habitat = world.mut(e, WildHabitat);
  habitat.birth = anchor;
  habitat.workCenter = anchor;
  habitat.leash = range;
  habitat.food = 0;
  habitat.nextPoint = undefined;
  habitat.nextStayAt = ctx.tick;
  if (world.get(e, StayPoint).cell !== anchor) world.mut(e, StayPoint).cell = anchor;
  if (!world.has(e, Frightened) && !world.has(e, Anger)) stopAtNextNode(world, e);
}
