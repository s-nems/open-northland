import { MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  AiOrder,
  ClaimAnimalOrder,
  EquipOrder,
  ErectSignpostOrder,
  ExploreOrder,
  hasMissionBehaviour,
  isMachinePlayer,
  MealBreak,
  MealBreakRetry,
  MoveGoal,
  NeedOrder,
  NoRegeneration,
  OpenChestOrder,
  OrderQueue,
  ownerOf,
  PlayerOrder,
  type QueueableOrderCommand,
  Rider,
  Settler,
  SettlerNeeds,
  StandIn,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import { TICKS_PER_SECOND } from '../../core/loop.js';
import type { Entity, World } from '../../ecs/world.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import type { BattleFront } from '../conflict/battle-alert.js';
import type { SystemContext } from '../context.js';
import {
  beginDrink,
  carriesNeeds,
  drinkDueOnTheWay,
  NEED_CRITICAL_THRESHOLD,
  NEED_DRIVE_THRESHOLD,
  needLevel,
  stoppingDraughtFor,
} from '../lifecycle/needs/index.js';
import { clearNavState } from '../movement/nav-state.js';
import { isFighterJob } from '../readviews/index.js';
import { runsPlayerEquipErrand } from '../settlers/action-owner.js';

// Hunger takes a settler off its player orders, and out of a fight, at the level the HUD marks it, the
// last stretch before it costs hitpoints, so a scout sent along a long run of signposts eats instead of
// starving on it.
// Fatigue costs nothing and waits for the orders to run out. Named addition: the original checks no
// need while a player's command runs.

/** How long hunger leaves a settler's orders, its fight and its work walks alone after it got no meal, or
 *  after the player ordered it on regardless. Approximation: one failed food search per stretch of a long
 *  walk, not per node. */
export const MEAL_BREAK_RETRY_TICKS = 20 * TICKS_PER_SECOND;

/**
 * Whether hunger takes `e` off its player orders or its fight now. Carried draughts were drunk at the nodes
 * it walked onto or between its blows, mead on a stop of the way. A rider keeps to its vehicle; a moored
 * ship lands its own (`vehicles/shipboard-needs.ts`).
 */
export function breaksForMeal(world: World, ctx: SystemContext, e: Entity): boolean {
  if (world.has(e, Rider)) return false;
  const needs = world.tryGet(e, SettlerNeeds);
  if (needs === undefined || needLevel(needs, 'hunger', ctx.tick) < NEED_CRITICAL_THRESHOLD) return false;
  return mayLeaveForMeal(world, ctx, e);
}

/** Whether `e`'s equip errand is still fetching a draught that restores hunger. */
export function fetchesHungerDraught(world: World, ctx: SystemContext, e: Entity): boolean {
  const order = world.tryGet(e, EquipOrder);
  if (order?.stage !== 'acquire' || order.goodType === null) return false;
  return contentIndex(ctx.content).goods.get(order.goodType)?.equip?.restorePct?.hunger !== undefined;
}

/**
 * Whether hunger at the drive level, or a meal the player ordered, comes before the work `e` does now; on
 * an equip errand of the player's only hunger at the critical level does. False wherever the planner does
 * not take the settler to a meal, so the work goes on meanwhile: it talks first when ordered to, waits to
 * drink the mead it carries, fetches a draught for its hunger, or a {@link MealBreakRetry} runs.
 */
export function leavesWorkForMeal(world: World, ctx: SystemContext, e: Entity): boolean {
  const ordered = world.tryGet(e, NeedOrder)?.need;
  if (ordered === 'hunger') return !mealRetryPending(world, ctx, e);
  if (ordered === 'enjoyment') return false;
  if (ordered === undefined && runsPlayerEquipErrand(world, e)) {
    return !fetchesHungerDraught(world, ctx, e) && breaksForMeal(world, ctx, e);
  }
  const needs = world.tryGet(e, SettlerNeeds);
  if (needs === undefined || needLevel(needs, 'hunger', ctx.tick) < NEED_DRIVE_THRESHOLD) return false;
  return mayLeaveForMeal(world, ctx, e) && stoppingDraughtFor(world, ctx, null, e, 'hunger') === null;
}

/** Whether a {@link MealBreakRetry} still holds hunger off `e`; one that has run out is dropped. */
function mealRetryPending(world: World, ctx: SystemContext, e: Entity): boolean {
  const retry = world.tryGet(e, MealBreakRetry);
  if (retry === undefined) return false;
  if (ctx.tick < retry.retryAt) return true;
  world.remove(e, MealBreakRetry);
  return false;
}

/**
 * Whether a hungry `e` may leave what it does to look for food. A soldier whose regeneration the player
 * prohibited keeps going, as it never leaves what it does to look for food; a computer seat's fighter is
 * left to its seat's refill, so a march holds together; and a unit a script controls keeps to the
 * script's walk. Drops a {@link MealBreakRetry} that has run out.
 */
export function mayLeaveForMeal(world: World, ctx: SystemContext, e: Entity): boolean {
  const jobType = world.tryGet(e, Settler)?.jobType ?? null;
  // A jobless settler never starves and the planner never visits it, so nothing would end its break.
  if (jobType === null || world.has(e, NoRegeneration)) return false;
  if (mealRetryPending(world, ctx, e)) return false;
  if (hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.NOT_CONTROLLABLE)) return false;
  if (!carriesNeeds(world, ctx.content, e)) return false;
  const owner = ownerOf(world, e);
  return !(owner !== undefined && isMachinePlayer(world, owner) && isFighterJob(ctx.content, jobType));
}

/**
 * Apply an order the player gives `e` at once (not one lined up behind another), `apply` answering
 * whether it was taken. One taken on a meal break, or with hunger already at the critical level, is
 * obeyed: hunger leaves the settler's orders alone for {@link MEAL_BREAK_RETRY_TICKS}, since the player
 * may be pulling it out of danger. A refused order leaves the break as it was. Run in the command
 * system, before this tick's drain.
 */
export function obeyDespiteHunger(world: World, ctx: SystemContext, e: Entity, apply: () => boolean): void {
  const needs = world.tryGet(e, SettlerNeeds);
  const hungry =
    needs !== undefined &&
    (world.has(e, MealBreak) || needLevel(needs, 'hunger', ctx.tick - 1) >= NEED_CRITICAL_THRESHOLD);
  if (!apply() || !hungry) return;
  world.remove(e, MealBreak);
  world.add(e, MealBreakRetry, { retryAt: ctx.tick + MEAL_BREAK_RETRY_TICKS });
}

/** Hold `e`'s orders while the needs drive feeds it. */
export function startMealBreak(world: World, e: Entity): void {
  world.remove(e, MealBreakRetry);
  world.add(e, MealBreak, { hungry: true });
}

/**
 * Take `e`, on an order and standing on a node, off it for a meal: the order goes back to the head
 * of its queue, to start afresh once it has eaten, and an explore sweep keeps its own marker and picks
 * its next leg then. The route goes too, so the planner sees the settler free and plans the meal.
 */
export function suspendWalkForMeal(world: World, terrain: TerrainGraph, e: Entity): void {
  suspendWalk(world, terrain, e);
  startMealBreak(world, e);
}

/**
 * Stop `e`, on an order and standing on a stop of its walk, to drink its mead there ({@link drinkDueOnTheWay});
 * false when none is due. The order goes back to the head of its queue as for a meal, and starts afresh
 * once the clip ends: a walk order parks behind it.
 */
export function suspendWalkToDrink(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  front: BattleFront,
  e: Entity,
): boolean {
  const draught = drinkDueOnTheWay(world, ctx, front, e);
  if (draught === null) return false;
  suspendWalk(world, terrain, e);
  beginDrink(world, ctx, e, draught);
  return true;
}

function suspendWalk(world: World, terrain: TerrainGraph, e: Entity): void {
  const resume = resumableOrder(world, terrain, e);
  if (resume !== null) {
    const origin = world.tryGet(e, AiOrder);
    const pending = { ...resume, ...(origin === undefined ? {} : { aiOrder: { ...origin } }) };
    const queue = world.tryMut(e, OrderQueue);
    const owner = ownerOf(world, e);
    if (queue !== undefined) queue.orders.unshift(pending);
    else if (owner !== undefined) world.add(e, OrderQueue, { orders: [pending], owner });
  }
  world.remove(e, AiOrder);
  world.remove(e, PlayerOrder);
  world.remove(e, ErectSignpostOrder);
  world.remove(e, OpenChestOrder);
  world.remove(e, ClaimAnimalOrder);
  clearNavState(world, e);
}

/** The command that starts `e`'s walking order over again, or null for an explore leg. */
function resumableOrder(world: World, terrain: TerrainGraph, e: Entity): QueueableOrderCommand | null {
  if (world.has(e, ExploreOrder)) return null;
  const chest = world.tryGet(e, OpenChestOrder);
  if (chest !== undefined) return { kind: 'openChest', entity: e, chest: chest.chest };
  const claim = world.tryGet(e, ClaimAnimalOrder);
  if (claim !== undefined) return { kind: 'claimAnimal', entity: e, animal: claim.animal };
  const signpost = world.tryGet(e, ErectSignpostOrder);
  if (signpost !== undefined) {
    const at = terrain.coordsOf(signpost.goal);
    return { kind: 'placeSignpost', entity: e, x: at.x, y: at.y };
  }
  const march = world.tryGet(e, PlayerOrder)?.attackMove;
  // Routing may have re-aimed the walk beside a unit standing on the ordered node.
  const goal = march?.goal ?? world.tryGet(e, StandIn)?.goal ?? world.tryGet(e, MoveGoal)?.cell;
  if (goal === undefined) return null;
  const at = terrain.coordsOf(goal);
  return { kind: march === undefined ? 'moveUnit' : 'attackMoveUnit', entity: e, x: at.x, y: at.y };
}

/**
 * Note that hungry `e`, or one the player ordered to eat, got no meal, so its work or the fight it was
 * called out of has it back for {@link MEAL_BREAK_RETRY_TICKS} before hunger asks again.
 */
export function noteMealUnserved(world: World, ctx: SystemContext, e: Entity): void {
  const retry = world.tryGet(e, MealBreakRetry);
  if (retry !== undefined && ctx.tick < retry.retryAt) return;
  world.add(e, MealBreakRetry, { retryAt: ctx.tick + MEAL_BREAK_RETRY_TICKS });
}

/** End `e`'s meal break, its orders resuming next tick. One that left it hungry, with nothing in reach
 *  to eat, holds off the next break for {@link MEAL_BREAK_RETRY_TICKS}. */
export function endMealBreak(world: World, ctx: SystemContext, e: Entity): void {
  world.remove(e, MealBreak);
  if (needLevel(world.get(e, SettlerNeeds), 'hunger', ctx.tick) >= NEED_DRIVE_THRESHOLD) {
    world.add(e, MealBreakRetry, { retryAt: ctx.tick + MEAL_BREAK_RETRY_TICKS });
  }
}
