import { HoldsPlace, WildHabitat } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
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

/** Whether `a` and `b` are bound alike: neither bound, or both to one birth point and range. A herd
 *  holds only animals bound alike, since a follower tied elsewhere could never reach its leader. An animal
 *  that holds its position is bound to its own point alone. */
export function sameLeash(world: World, a: Entity, b: Entity): boolean {
  if (a !== b && (world.has(a, HoldsPlace) || world.has(b, HoldsPlace))) return false;
  const first = world.tryGet(a, WildHabitat);
  const second = world.tryGet(b, WildHabitat);
  if (first?.leash !== second?.leash) return false;
  return first?.leash === undefined || first.birth === second?.birth;
}

/** How far a ring search from `from` may reach and still find ground on the leash: `limit`, or less
 *  where the leash's far edge lies nearer. */
export function leashSearchReach(
  terrain: TerrainGraph,
  from: NodeId,
  leash: Leash | undefined,
  limit: number,
): number {
  if (leash === undefined) return limit;
  return Math.min(limit, hexNodeDistance(terrain, from, leash.centre) + leash.range);
}

/** Whether `node` lies on the leash's ground; every node does without one. */
export function insideLeash(terrain: TerrainGraph, leash: Leash | undefined, node: NodeId): boolean {
  return leash === undefined || hexNodeDistance(terrain, node, leash.centre) <= leash.range;
}
