import { WildHabitat } from '../../components/index.js';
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

/** Whether `node` lies on the leash's ground; every node does without one. */
export function insideLeash(terrain: TerrainGraph, leash: Leash | undefined, node: NodeId): boolean {
  return leash === undefined || hexNodeDistance(terrain, node, leash.centre) <= leash.range;
}
