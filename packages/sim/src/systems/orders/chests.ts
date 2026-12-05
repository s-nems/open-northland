import {
  Age,
  addCurrentAtomic,
  Chest,
  CurrentAtomic,
  OpenChestOrder,
  Owner,
  Person,
  PlayerOrder,
  Position,
  Settler,
} from '../../components/index.js';
import type { Command } from '../../core/commands/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import { jobCanOpenChest, OPEN_CHEST_ATOMIC_ID } from '../chests/index.js';
import type { System, SystemContext } from '../context.js';
import { resourceWorkCell } from '../footprint/index.js';
import { atomicClipName, atomicDurationForName } from '../readviews/animations.js';
import { personJobOf, settlerIdentity } from '../readviews/index.js';
import { navigationLimitFor } from '../signposts/index.js';
import { entityNode } from '../spatial/nodes.js';
import { deferOrderDuringAtomic, isOrderableSettler } from './guards.js';
import { moveUnit } from './movement.js';

/** Only a human opens a chest, as in the original: owned livestock and children open nothing. */
function canOpenChest(world: World, ctx: SystemContext, settler: Entity, chest: Entity): boolean {
  if (!world.isAlive(chest) || !world.has(chest, Chest)) return false;
  if (!world.has(settler, Person) || world.has(settler, Age)) return false;
  return jobCanOpenChest(ctx.content, personJobOf(world, ctx.content, settler), world.get(chest, Chest).kind);
}

/**
 * Order one owned settler to open `chest` - see the command doc. Runs as a normal {@link moveUnit} walk to
 * the chest's nearest work cell carrying an {@link OpenChestOrder}, which {@link chestOrderSystem} turns
 * into the open-chest clip on arrival. Returns whether the order was taken.
 */
export function orderOpenChest(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'openChest' }>,
): boolean {
  const terrain = ctx.terrain;
  if (terrain === undefined) return false; // mapless sim: no cells to walk
  const e = command.entity;
  if (!isOrderableSettler(world, e) || !world.has(e, Position)) return false;
  if (!canOpenChest(world, ctx, e, command.chest)) return false;
  const stance = resourceWorkCell(world, ctx, terrain, command.chest, entityNode(world, terrain, e));
  // Refused ahead of the park, like the walk's own confinement check, so a refused order neither parks
  // nor displaces an earlier parked one.
  const limit = navigationLimitFor(world, ctx.content, terrain, e);
  if (limit !== null && !limit.allowsNode(stance)) return false;
  // A non-interruptible atomic parks the whole command, as an inner moveUnit alone would strand the marker.
  if (deferOrderDuringAtomic(world, ctx, e, command)) return true;
  const c = terrain.coordsOf(stance);
  // A refused walk leaves no marker behind.
  if (!moveUnit(world, ctx, { kind: 'moveUnit', entity: e, x: c.x, y: c.y })) return false;
  world.add(e, OpenChestOrder, { chest: command.chest });
  return true;
}

/**
 * Turn an arrived {@link OpenChestOrder} into the one-shot open-chest clip. Runs after the player-order
 * system retires the walk and before the planner, so the clip starts before the economy could re-task the
 * settler. The chest is re-checked on arrival because it may have been opened by someone else en route;
 * two openers arriving together both bend down, and the second's effect finds the chest gone.
 */
export const chestOrderSystem: System = (world, ctx) => {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  // Canonical order: two openers arriving the same tick take their clips in id order, so the lower id's
  // completes first and takes the reward while the other whiffs; the copy also frees the loop to remove
  // the marker it iterates.
  for (const e of world.canonicalQuery(Settler, OpenChestOrder)) {
    const chest = world.get(e, OpenChestOrder).chest;
    if (!canOpenChest(world, ctx, e, chest) || !world.has(e, Owner)) {
      world.remove(e, OpenChestOrder); // chest gone, or the settler no longer qualifies
      continue;
    }
    if (world.has(e, PlayerOrder)) continue; // still walking the order out, or setting a load down first
    if (world.has(e, CurrentAtomic)) {
      world.remove(e, OpenChestOrder); // a need drive took over - the order is abandoned
      continue;
    }
    world.remove(e, OpenChestOrder);
    const here = entityNode(world, terrain, e);
    if (resourceWorkCell(world, ctx, terrain, chest, here) !== here) continue; // the walk ended elsewhere
    const settler = settlerIdentity(world, ctx.content, e);
    const p = world.get(chest, Position);
    const target = nodeOfPosition(p.x, p.y);
    // `tribetypes.ini` binds the open-chest clip to the woman and civilian only; every other adult trade
    // reaches it through its `baseatomics` parent, which the civilian fallback stands in for.
    addCurrentAtomic(world, e, {
      atomicId: OPEN_CHEST_ATOMIC_ID,
      duration: atomicDurationForName(
        ctx.content,
        atomicClipName(ctx.content, settler, OPEN_CHEST_ATOMIC_ID),
      ),
      effect: { kind: 'openChest', chest },
      targetEntity: chest,
      targetTile: { x: target.hx, y: target.hy },
    });
  }
};
