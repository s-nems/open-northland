import type { Entity, World } from '../../ecs/world.js';
import type { NodeId } from '../../nav/terrain/index.js';
import { atOrWalk } from './atomics/start.js';
import { stepIn } from './indoors.js';

/**
 * Walk `e` to `door`, then step it inside `building` on arrival and run `then`. The `Resting` marker it
 * sets means "inside", which the render draws only through the workplace's own craft choreography; a
 * re-plan sheds it unless a family duty, a manned post, or an alarm still holds the settler in.
 */
export function enterBuilding(
  world: World,
  e: Entity,
  building: Entity,
  here: NodeId,
  door: NodeId,
  then?: () => void,
): void {
  atOrWalk(world, e, here, door, () => {
    stepIn(world, e, building);
    then?.();
  });
}
