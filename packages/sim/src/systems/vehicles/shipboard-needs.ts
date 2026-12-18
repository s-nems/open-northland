import {
  LISTEN_ATOMIC_ID,
  MealBreakRetry,
  needsEnabled,
  ownerOf,
  Position,
  Rider,
  recordGoods,
  Settler,
  SettlerNeeds,
  TALK_ATOMIC_ID,
  VehicleStock,
  vehicleStockEntries,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import { BattleFront } from '../conflict/battle-alert.js';
import type { System, SystemContext } from '../context.js';
import {
  applyNeedUnits,
  carriesNeeds,
  drinkPressingDraughtsUnseen,
  mutNeeds,
  NEED_DRIVE_THRESHOLD,
  needLevel,
} from '../lifecycle/needs/index.js';
import { MEAL_BREAK_RETRY_TICKS, mayLeaveForMeal, startMealBreak } from '../orders/meal-break.js';
import { atomicClipName, atomicDuration, atomicEventChannelDelta } from '../readviews/animations.js';
import { ATOMIC_EVENT_CHANNEL, isFood, jobIgnoresHomeHouse, settlerIdentity } from '../readviews/index.js';
import { isAboardShip } from '../readviews/vehicles.js';
import { MEAL_UNITS } from '../settlers/atomics/effects/goods/index.js';
import { EAT_ATOMIC_ID, mealAtomicId, SLEEP_ATOMIC_ID } from '../settlers/atomics/start.js';
import { canonicalById } from '../spatial/nodes.js';
import { landingOf, landRider, letsRidersOut, pinnedTraderOf } from './crew.js';
import { consumeVehicleGood } from './stock.js';

const { REST, HUNGER, LEISURE } = ATOMIC_EVENT_CHANNEL;

/**
 * SHIPBOARD NEEDS - a settler riding inside a ship answers its needs aboard (owner's choice; whether the
 * original serves a rider aboard is unconfirmed): hungry or tired, it first drinks what it carries, as on
 * land; still hungry, it steps ashore for a meal where the ship lies moored ({@link eatAshore}) and
 * otherwise eats a unit of food out of the ship's hold; tired, it sleeps; short of company, it chats with
 * a fellow passenger. Each is worth what the clip the settler would play on land pays in, rest counting
 * half as out of doors, and a rider is served at most once per length of that clip, phased by its id, so a
 * voyage paces its meals as a day ashore would. Piety waits for land.
 */
export const shipboardNeedsSystem: System = (world, ctx) => {
  if (!needsEnabled(world)) return;
  // Most ticks serve nobody, so the riders are grouped only on the ships where one may be served.
  let serving: Set<Entity> | undefined;
  for (const e of world.query(Rider, Settler)) {
    if (world.has(e, Position) || !isAboardShip(world, ctx.content, e)) continue;
    if (!mayBeServed(world, ctx, e)) continue;
    serving ??= new Set();
    serving.add(world.get(e, Rider).vehicle);
  }
  if (serving === undefined) return;
  const front = new BattleFront(world, ctx);
  const aboard = new Map<Entity, Entity[]>();
  for (const e of world.query(Rider, Settler)) {
    if (world.has(e, Position) || !isAboardShip(world, ctx.content, e)) continue;
    const vehicle = world.get(e, Rider).vehicle;
    if (!serving.has(vehicle)) continue;
    const riders = aboard.get(vehicle);
    if (riders === undefined) aboard.set(vehicle, [e]);
    else riders.push(e);
  }
  for (const vehicle of canonicalById([...aboard.keys()])) {
    const riders = canonicalById(aboard.get(vehicle) ?? []);
    const hull = world.get(vehicle, Position);
    const deck = nodeOfPosition(hull.x, hull.y);
    for (const e of riders) {
      if (!carriesNeeds(world, ctx.content, e)) continue;
      drinkPressingDraughtsUnseen(world, ctx, front, e, deck);
      eatAshore(world, ctx, front, e, vehicle) ||
        eatAboard(world, ctx, e, vehicle) ||
        sleepAboard(world, ctx, e) ||
        chatAboard(world, ctx, e, riders);
    }
  }
};

/** Whether `e` passes the need and the pacing of a meal, a sleep or a chat this tick: what each of them
 *  asks before anything else, so a ship with no such rider aboard serves nobody and changes nothing. */
function mayBeServed(world: World, ctx: SystemContext, e: Entity): boolean {
  if (!carriesNeeds(world, ctx.content, e)) return false;
  const settler = settlerIdentity(world, ctx.content, e);
  const needs = world.get(e, SettlerNeeds);
  return (
    (needLevel(needs, 'hunger', ctx.tick) >= NEED_DRIVE_THRESHOLD &&
      due(ctx, e, atomicDuration(ctx.content, settler, EAT_ATOMIC_ID))) ||
    (needLevel(needs, 'fatigue', ctx.tick) >= NEED_DRIVE_THRESHOLD &&
      due(ctx, e, atomicDuration(ctx.content, settler, SLEEP_ATOMIC_ID))) ||
    (needLevel(needs, 'enjoyment', ctx.tick) >= NEED_DRIVE_THRESHOLD &&
      due(ctx, e, atomicDuration(ctx.content, settler, TALK_ATOMIC_ID)))
  );
}

/** Whether `e` is due a round of `atomicId` this tick: once per the clip's length, phased by its id. */
function due(ctx: SystemContext, e: Entity, duration: number): boolean {
  return (ctx.tick + e) % Math.max(1, duration) === 0;
}

/** The bar one full play of `atomicId` moves on `channel` for this settler, out in the field. */
function clipWorth(ctx: SystemContext, world: World, e: Entity, atomicId: number, channel: number): number {
  const clip = atomicClipName(ctx.content, settlerIdentity(world, ctx.content, e), atomicId);
  return clip === undefined ? 0 : atomicEventChannelDelta(ctx.content, clip, channel);
}

/**
 * A hungry rider of a ship that lies moored under no order steps out on a meal break, as hunger takes a
 * settler off its orders on land, and the rider rung brings it back aboard once it has eaten: the hold is
 * for the voyage, and a crew eating it at the shore outpaces the hand restocking it. A rider that may not
 * look for food, or that found none ashore within the retry, eats from the hold; a pinned trade ship's
 * crew always does, and so does a crew whose shore the battle alert holds, which waits out the retry
 * aboard. Named addition, not taken from the original.
 */
function eatAshore(
  world: World,
  ctx: SystemContext,
  front: BattleFront,
  e: Entity,
  vehicle: Entity,
): boolean {
  if (needLevel(world.get(e, SettlerNeeds), 'hunger', ctx.tick) < NEED_DRIVE_THRESHOLD) return false;
  if (!due(ctx, e, atomicDuration(ctx.content, settlerIdentity(world, ctx.content, e), EAT_ATOMIC_ID)))
    return false;
  if (!letsRidersOut(world, ctx, vehicle) || pinnedTraderOf(world, vehicle) !== null) return false;
  if (!mayLeaveForMeal(world, ctx, e)) return false;
  const landing = landingOf(world, ctx, vehicle);
  if (landing === null) return false;
  const owner = ownerOf(world, e);
  if (owner !== undefined && front.holdsRestAt(e, owner, landing)) {
    world.add(e, MealBreakRetry, { retryAt: ctx.tick + MEAL_BREAK_RETRY_TICKS });
    return false;
  }
  landRider(world, ctx, e, landing);
  startMealBreak(world, e);
  return true;
}

function eatAboard(world: World, ctx: SystemContext, e: Entity, vehicle: Entity): boolean {
  const settler = settlerIdentity(world, ctx.content, e);
  if (needLevel(world.get(e, SettlerNeeds), 'hunger', ctx.tick) < NEED_DRIVE_THRESHOLD) return false;
  if (!due(ctx, e, atomicDuration(ctx.content, settler, EAT_ATOMIC_ID))) return false;
  const food = vehicleStockEntries(world.get(vehicle, VehicleStock)).find(
    ([good, line]) => line.current > 0 && isFood(ctx, good),
  );
  if (food === undefined) return false;
  const worth = clipWorth(ctx, world, e, mealAtomicId(ctx.content, settler, food[0]), HUNGER);
  if (worth <= 0 || !consumeVehicleGood(world, vehicle, ctx.content, food[0])) return false;
  recordGoods(world, ownerOf(world, e), 'goodsConsumed', food[0], MEAL_UNITS);
  const s = mutNeeds(world, e, ctx.tick);
  s.hunger = applyNeedUnits(s.hunger, worth);
  return true;
}

function sleepAboard(world: World, ctx: SystemContext, e: Entity): boolean {
  const settler = settlerIdentity(world, ctx.content, e);
  if (needLevel(world.get(e, SettlerNeeds), 'fatigue', ctx.tick) < NEED_DRIVE_THRESHOLD) return false;
  if (!due(ctx, e, atomicDuration(ctx.content, settler, SLEEP_ATOMIC_ID))) return false;
  const rest = clipWorth(ctx, world, e, SLEEP_ATOMIC_ID, REST);
  const worth = jobIgnoresHomeHouse(ctx.content, settler.jobType) ? rest : Math.trunc(rest / 2);
  if (worth <= 0) return false;
  const s = mutNeeds(world, e, ctx.tick);
  s.fatigue = applyNeedUnits(s.fatigue, worth);
  return true;
}

/** A talk with the first other passenger aboard, who listens: each gets what its half of a chat pays. */
function chatAboard(world: World, ctx: SystemContext, e: Entity, riders: readonly Entity[]): boolean {
  const settler = settlerIdentity(world, ctx.content, e);
  if (needLevel(world.get(e, SettlerNeeds), 'enjoyment', ctx.tick) < NEED_DRIVE_THRESHOLD) return false;
  const listener = riders.find((other) => other !== e && !world.has(other, Position));
  if (listener === undefined) return false;
  if (!due(ctx, e, atomicDuration(ctx.content, settler, TALK_ATOMIC_ID))) return false;
  const talked = clipWorth(ctx, world, e, TALK_ATOMIC_ID, LEISURE);
  if (talked <= 0) return false;
  const s = mutNeeds(world, e, ctx.tick);
  s.enjoyment = applyNeedUnits(s.enjoyment, talked);
  if (carriesNeeds(world, ctx.content, listener)) {
    const heard = clipWorth(ctx, world, listener, LISTEN_ATOMIC_ID, LEISURE);
    const l = mutNeeds(world, listener, ctx.tick);
    l.enjoyment = applyNeedUnits(l.enjoyment, heard);
  }
  return true;
}
