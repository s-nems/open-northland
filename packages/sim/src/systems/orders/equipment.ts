import type { EquipCategory } from '@open-northland/data';
import {
  cutAtomicForOrder,
  Equipment,
  EquipOrder,
  type EquipOrderIntent,
  equipSlotValue,
  MISC_EQUIP_SLOTS,
  MoveGoal,
  PathRequest,
  PlayerOrder,
  Position,
  Stranded,
  TrainingOrder,
} from '../../components/index.js';
import type { Command } from '../../core/commands/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import {
  canEquipCategory,
  heldJobOf,
  heroMayCarry,
  isHeroJob,
  mayChangeEquipSlot,
} from '../readviews/index.js';
import { isOrderableSettler, supersedeStandingOrders } from './guards.js';

/**
 * The equip order handlers validate and stamp the {@link EquipOrder} errand; a drive runs it.
 * Wearability is checked here as well as in the picker so a profession change between opening the window
 * and clicking a row cannot dress a civilian in arms or hand a fighter a tool.
 */

/** Whether (`group`, `slot`) addresses a real equipment slot (the misc row indexed, 0 elsewhere). */
function isValidSlotAddress(group: EquipCategory, slot: number): boolean {
  if (!Number.isInteger(slot)) return false;
  if (group === 'misc') return slot >= 0 && slot < MISC_EQUIP_SLOTS;
  return slot === 0;
}

/** The shared issuer guard: a living owned settler who may change the `group` slot, with a trade or a
 *  monster's species, standing somewhere. A jobless settler is refused because the planner ladder never
 *  plans one, so its errand would sit inert forever. */
function isEquipOrderable(world: World, ctx: SystemContext, e: Entity, group: EquipCategory): boolean {
  return (
    isOrderableSettler(world, e) &&
    world.has(e, Position) &&
    mayChangeEquipSlot(world, e, group) &&
    heldJobOf(world, ctx.content, e) !== null
  );
}

/**
 * Stamp or queue an errand. A player order for another equipment slot waits behind the active player
 * errand; a later order for the same slot remains latest-wins. `returnTo` captures the issue position
 * unless the order skips the return.
 */
function stampEquipOrder(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  spec: { group: EquipCategory; slot: number; goodType: number | null; skipReturn: boolean },
): void {
  const { skipReturn, ...target } = spec;
  const p = world.get(e, Position);
  const n = nodeOfPosition(p.x, p.y);
  const intent: EquipOrderIntent = {
    ...target,
    returnTo: skipReturn ? null : terrain.nodeAtClamped(n.hx, n.hy),
  };
  supersedeStandingOrders(world, ctx, e); // queued or active, this errand is the latest order
  const active = world.tryMut(e, EquipOrder);
  if (active?.issuer === 'player' && (active.group !== spec.group || active.slot !== spec.slot)) {
    active.queued ??= [];
    // A queued return heads for where the active errand began, not where its walk has led by now.
    // Behind an errand that keeps no such spot, it heads for where this order was given.
    const returnTo = intent.returnTo === null ? null : (active.returnTo ?? intent.returnTo);
    const queuedIntent = { ...intent, returnTo };
    const sameSlot = active.queued.findIndex(
      (queued) => queued.group === spec.group && queued.slot === spec.slot,
    );
    if (sameSlot < 0) active.queued.push(queuedIntent);
    else active.queued[sameSlot] = queuedIntent;
    return;
  }
  const queued = active?.issuer === 'player' ? (active.queued ?? []) : [];
  cutAtomicForOrder(world, e);
  world.remove(e, MoveGoal);
  world.remove(e, PathRequest);
  world.remove(e, Stranded);
  world.remove(e, PlayerOrder);
  world.remove(e, TrainingOrder); // and a barracks drill, which outranks this errand and would outlast it
  world.add(e, EquipOrder, {
    ...intent,
    stage: 'acquire',
    issuer: 'player',
    queued,
  });
}

/**
 * Order one owned adult settler to put `goodType` on in slot (`group`, `slot`) - see the command doc. The
 * slot address must exist, and a good with no `equip` class is not wearable. True when the order was taken.
 */
export function equipGood(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'equipGood' }>,
): boolean {
  const terrain = ctx.terrain;
  if (terrain === undefined) return false; // mapless sim: no stores to fetch from
  const e = command.entity;
  if (!isEquipOrderable(world, ctx, e, command.group)) return false;
  const jobType = heldJobOf(world, ctx.content, e);
  if (!isValidSlotAddress(command.group, command.slot)) return false;
  const good = contentIndex(ctx.content).goods.get(command.goodType);
  if (good?.equip === undefined || good.equip.category !== command.group) return false;
  if (!canEquipCategory(ctx.content, jobType, command.group)) return false;
  if (isHeroJob(ctx.content, jobType) && !heroMayCarry(ctx.content, command.goodType)) return false;
  stampEquipOrder(world, ctx, terrain, e, {
    group: command.group,
    slot: command.slot,
    goodType: command.goodType,
    skipReturn: command.skipReturn === true,
  });
  return true;
}

/**
 * Order one owned adult settler to take the good in slot (`group`, `slot`) off - see the command doc.
 * An empty slot (or a settler with no {@link Equipment} at all) is a recoverable no-op. True when the order
 * was taken.
 */
export function unequipGood(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'unequipGood' }>,
): boolean {
  const terrain = ctx.terrain;
  if (terrain === undefined) return false;
  const e = command.entity;
  if (!isEquipOrderable(world, ctx, e, command.group)) return false;
  if (!isValidSlotAddress(command.group, command.slot)) return false;
  const eq = world.tryGet(e, Equipment);
  if (eq === undefined || equipSlotValue(eq, command.group, command.slot) === null) return false;
  stampEquipOrder(world, ctx, terrain, e, {
    group: command.group,
    slot: command.slot,
    goodType: null,
    skipReturn: false,
  });
  return true;
}
