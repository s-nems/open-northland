import { FamilyDuty, Garrison, Position, Residence, Resting, Sheltering } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../../nav/halfcell.js';
import type { MapContext } from '../context.js';
import { atInteractionNode } from '../footprint/index.js';

export function stepIn(world: World, e: Entity, building: Entity): void {
  world.add(e, Resting, { at: building });
}

export function isInside(world: World, e: Entity, building: Entity): boolean {
  return world.tryGet(e, Resting)?.at === building;
}

/**
 * Whether a system outside the drive ladder is holding `e` indoors, so a re-plan leaves its `Resting`
 * marker alone: shedding it would pop the settler out of cover and back in every tick.
 */
export function heldIndoors(world: World, e: Entity): boolean {
  return world.has(e, FamilyDuty) || world.has(e, Garrison) || world.has(e, Sheltering);
}

/**
 * Whether `e` is at its own house, the state the at-home need rules key on: indoors there, or standing on
 * its door node. Original behavior: a settler counts as at home while its map position is its home's door
 * point, which is where it stands indoors and where it eats a meal taken from the home's own larder.
 */
export function isAtOwnHome(world: World, ctx: MapContext, e: Entity): boolean {
  const home = world.tryGet(e, Residence)?.home;
  if (home === undefined) return false;
  if (isInside(world, e, home)) return true;
  const p = world.tryGet(e, Position);
  return (
    p !== undefined &&
    atInteractionNode(world, ctx, home, nodeHxOfPosition(p.x, p.y), nodeHyOfPosition(p.x, p.y))
  );
}

export function stepOut(world: World, e: Entity): void {
  standDownFromPost(world, e);
  world.remove(e, Resting);
}

/**
 * Let `e` out of its own home as an order walks it away. A child order holds a parent there and the at-home
 * top-up a settler between two rounds, and either would leave its indoor marker on for the whole walk. A
 * shelter on alarm and a garrison's post keep their people by their own rules.
 */
export function leaveOwnHome(world: World, e: Entity): void {
  const home = world.tryGet(e, Residence)?.home;
  if (home === undefined || !isInside(world, e, home)) return;
  if (!world.has(e, Garrison) && !world.has(e, Sheltering)) stepOut(world, e);
}

/**
 * Take the post inside `building`: stand on its own tile and remember the doorstep to come back to. This is
 * the extra move a garrison makes, so its shot leaves the tower instead of its doorstep.
 *
 * This, `standDownFromPost` and a script's teleport results are the only writes to a settler's `Position`
 * outside the movement system, and the two here land it on a building's own walk-blocked node, so a
 * settler-position-keyed spatial index would have to account for them.
 */
export function takePost(world: World, e: Entity, building: Entity): void {
  const at = world.tryGet(building, Position);
  const from = world.tryMut(e, Position);
  if (at === undefined || from === undefined) return;
  world.add(e, Garrison, { post: building, returnTo: { x: from.x, y: from.y } });
  from.x = at.x;
  from.y = at.y;
}

/**
 * Leaving the building ends any garrison duty. The doorstep is restored only while the settler still stands
 * where `takePost` put it: another drive can march a garrison off its tower without passing through here,
 * and restoring that settler's doorstep would teleport it across the map.
 */
function standDownFromPost(world: World, e: Entity): void {
  const held = world.tryGet(e, Garrison);
  if (held === undefined) return;
  const pos = world.tryMut(e, Position);
  const at = world.tryGet(held.post, Position);
  if (pos !== undefined && at !== undefined && pos.x === at.x && pos.y === at.y) {
    pos.x = held.returnTo.x;
    pos.y = held.returnTo.y;
  }
  world.remove(e, Garrison);
}
