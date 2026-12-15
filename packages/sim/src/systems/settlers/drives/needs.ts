import { jobCanPray } from '@open-northland/data';
import {
  Carrying,
  Chat,
  isMachinePlayer,
  type NeedKind,
  NeedOrder,
  NoRegeneration,
  OrderQueue,
  ownerOf,
  Settler,
  type SettlerIdentity,
  SettlerNeeds,
  type SettlerNeedsView,
} from '../../../components/index.js';
import type { Fixed } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import type { BattleFront } from '../../conflict/battle-alert.js';
import type { SystemContext } from '../../context.js';
import { wearLodging } from '../../family/lodging.js';
import {
  carriesNeeds,
  DRINK_IN_PLACE_LEVEL,
  drinkPressingDraughts,
  mutNeeds,
  NEED_CRITICAL_THRESHOLD,
  NEED_DRIVE_THRESHOLD,
  NEED_SATED_THRESHOLD,
  needLevel,
  stoppingDraughtFor,
  stopToDrink,
} from '../../lifecycle/needs/index.js';
import { noteOrderedMealUnserved } from '../../orders/meal-break.js';
import { atomicDuration } from '../../readviews/animations.js';
import { isEdibleFoodIn, jobNeedsReligion, personJobOfSettler } from '../../readviews/index.js';
import { type NavigationLimit, rankFromSpot } from '../../signposts/index.js';
import type { SupplyTally } from '../../stores/index.js';
import { MEAL_UNITS } from '../atomics/effects/goods/index.js';
import {
  atOrWalk,
  PRAY_ATOMIC_ID,
  type Serving,
  SLEEP_ATOMIC_ID,
  startAtomic,
  startMeal,
} from '../atomics/start.js';
import { enterBuilding } from '../indoors.js';
import type { PlannerSpacing } from '../planner/spacing.js';
import {
  chooseMeal,
  claimBush,
  nearestPrayerSite,
  releaseBushClaim,
  type TargetCandidates,
} from '../targets/index.js';
import { fillCompanyOnComingHome } from './at-home.js';
import { prayAtHome, sleepAtHome } from './home-errands.js';
import { prayerStand } from './prayer-stand.js';
import { restingCell } from './rest-spot.js';
import { eatAtPost, eatOffShelf, sleepAtPost } from './tower-post.js';

// The needs drives: the highest-priority rungs of the planner ladder. Eat outranks sleep outranks pray,
// and an unsatisfiable need falls through to normal work rather than freezing the settler. Every rung
// fires at the one shared NEED_DRIVE_THRESHOLD, the level a settler leaves its work at. On a computer
// seat a seek that fails writes the sated level over its bar instead (`settleUnservedNeedForAi`).
// Only a settler whose bars move answers them at all ({@link carriesNeeds}): a hero, or a unit whose needs
// a script froze (`MISSIONS.md`, behaviour bit 0), would otherwise spend what it eats on a bar that stays.

/**
 * Whether any needs rung would fire for `e`. Piety counts only for a trade that prays: every other
 * trade's bar can pin with nothing able to serve it. A need the player ordered fires its rung whatever
 * the bar reads.
 */
export function anyNeedPressing(world: World, ctx: SystemContext, e: Entity): boolean {
  if (!carriesNeeds(world, ctx.content, e)) return false;
  const settler = world.get(e, Settler);
  const needs = world.get(e, SettlerNeeds);
  const ordered = orderedNeed(world, e);
  return (
    ordered !== undefined ||
    needLevel(needs, 'hunger', ctx.tick) >= NEED_DRIVE_THRESHOLD ||
    needLevel(needs, 'fatigue', ctx.tick) >= NEED_DRIVE_THRESHOLD ||
    (needs.piety >= NEED_DRIVE_THRESHOLD &&
      jobCanPray(ctx.content.jobs, personJobOfSettler(world, ctx.content, e, settler)) &&
      jobNeedsReligion(ctx.content, personJobOfSettler(world, ctx.content, e, settler)))
  );
}

/** The need the player ordered this settler to answer now, or undefined. */
export function orderedNeed(world: World, e: Entity): NeedKind | undefined {
  return world.tryGet(e, NeedOrder)?.need;
}

/**
 * Drop a need order nothing answered this pass (no food or temple in reach, or the alarm outranking the
 * need) while orders wait behind it (`OrderQueue`), so the queue moves on instead of holding for what may
 * never come. Without a queue the order stands until something answers it. A chat already under way
 * answers a talk order on its own.
 */
export function dropUnservedNeedOrder(world: World, e: Entity): void {
  if (world.has(e, NeedOrder) && world.has(e, OrderQueue) && !world.has(e, Chat)) world.remove(e, NeedOrder);
}

/**
 * Whether `need`'s rung fires at all: the bar is over its threshold, or the player ordered that need
 * answered.
 */
function pressing(level: Fixed, ordered: NeedKind | undefined, need: NeedKind): boolean {
  return ordered === need || level >= NEED_DRIVE_THRESHOLD;
}

/** Whether {@link answerNeedInPlace} may act for `e`: a need order waits, or hunger or fatigue, the bars it
 *  answers where `e` stands, is at the drive level. False proves it does nothing. */
export function mayAnswerNeedInPlace(world: World, tick: number, e: Entity): boolean {
  if (world.has(e, NeedOrder)) return true;
  const needs = world.tryGet(e, SettlerNeeds);
  return (
    needs !== undefined &&
    (needLevel(needs, 'hunger', tick) >= NEED_DRIVE_THRESHOLD ||
      needLevel(needs, 'fatigue', tick) >= NEED_DRIVE_THRESHOLD)
  );
}

/**
 * Whether the settler may go looking for what `need` wants rather than answer it from what it carries.
 * A soldier whose regeneration the player prohibited may not, and an explicit order overrides that -
 * which is how the original gates its own need task on the refresh-in-world flag.
 */
function maySeek(world: World, e: Entity, ordered: NeedKind | undefined, need: NeedKind): boolean {
  return ordered === need || !world.has(e, NoRegeneration);
}

/** The settler's bars once carried draughts have answered them; read each with {@link needLevel}. */
function needsAfterDraughts(world: World, ctx: SystemContext, e: Entity): SettlerNeedsView {
  drinkPressingDraughts(world, ctx, e);
  return world.get(e, SettlerNeeds);
}

/** Whether `need` waits for the draught the settler stops to drink on its way rather than send it off to
 *  food or a bed. */
function waitsForDraught(
  world: World,
  ctx: SystemContext,
  front: BattleFront,
  e: Entity,
  need: 'hunger' | 'fatigue',
): boolean {
  return stoppingDraughtFor(world, ctx, front, e, need) !== null;
}

/**
 * The in-place half of the needs ladder, for a settler that must hold its ground: {@link planNeeds}'s rung
 * order with every tail that walks or lies down removed, a tower's bed included, so fatigue no draught
 * answers waits for the end of the fight.
 *
 * What is left to answer with is thin on purpose: a garrison eats from its tower, a settler under cover
 * from its shelter's stock (owner ruling), and a field unit eats only what it happens to carry. Critical
 * hunger takes a unit allowed to regenerate out of the fight on a meal break
 * (`conflict/hunger-break.ts`); one forbidden to is the player's to pull out, with a move order or an
 * ordered meal.
 */
export function answerNeedInPlace(
  world: World,
  ctx: SystemContext,
  front: BattleFront,
  e: Entity,
  settler: SettlerIdentity,
  /** The building `e` is held inside, whose own stock it may eat from. */
  larder?: Entity,
): boolean {
  if (!carriesNeeds(world, ctx.content, e)) return false;
  if (orderedNeed(world, e) === 'piety' && !jobCanPray(ctx.content.jobs, settler.jobType))
    world.remove(e, NeedOrder);
  const ordered = orderedNeed(world, e);
  const needs = needsAfterDraughts(world, ctx, e);
  if (stopToDrink(world, ctx, front, e, NEED_DRIVE_THRESHOLD)) return true;
  const fatigue = needLevel(needs, 'fatigue', ctx.tick);
  if (pressing(needLevel(needs, 'hunger', ctx.tick), ordered, 'hunger')) {
    const seek = maySeek(world, e, ordered, 'hunger');
    if (seek && eatCarried(world, ctx, e, settler, world.tryGet(e, Carrying))) return true;
    if (seek && eatAtPost(world, ctx, e, settler)) return true;
    if (seek && larder !== undefined && eatOffShelf(world, ctx, e, settler, larder)) return true;
    if (seek) settleUnservedNeedForAi(world, ctx.tick, e, 'hunger');
  }
  if (pressing(fatigue, ordered, 'fatigue') && maySeek(world, e, ordered, 'fatigue')) {
    settleUnservedNeedForAi(world, ctx.tick, e, 'fatigue');
  }
  return false;
}

/** Eat one unit of carried food where the settler stands; false when it carries none. */
function eatCarried(
  world: World,
  ctx: SystemContext,
  e: Entity,
  settler: SettlerIdentity,
  load: { goodType: number; amount: number } | undefined,
): boolean {
  if (load === undefined || load.amount <= 0 || !isEdibleFoodIn(ctx.content, load.goodType)) return false;
  return startMeal(world, ctx, e, settler, { kind: 'eat', goodType: load.goodType, from: null });
}

/**
 * Run the needs ladder for one idle settler: carried draughts, then eat, sleep and pray. Returns true when
 * a rung acted and the settler is spoken for this tick, false when every need is below its threshold or
 * unsatisfiable, in which case the caller falls through to work with the unsatisfied bar clamped at ONE.
 *
 * A settler on alert answers a need in place, as {@link answerNeedInPlace} does, except that it walks to
 * food once its hunger turns critical: hunger alone costs hitpoints, so a standoff that never comes to
 * blows cannot starve a unit that is free to go. `onAlert` is asked only where its answer decides a walk,
 * a bed or a prayer.
 */
export function planNeeds(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  settler: SettlerIdentity,
  here: NodeId,
  load: { goodType: number; amount: number } | undefined,
  targets: TargetCandidates,
  /** Live pickup claims: food another eater is walking to is left to it, and a walk to a shelf claims
   *  its meal there. */
  supply: SupplyTally,
  /** The settler's signpost confinement; a need is only sought inside it. */
  limit: NavigationLimit | null,
  /** The planner-tick occupancy state the sleep rung picks a resting spot out of. */
  spacing: PlannerSpacing,
  front: BattleFront,
  /** Memoized by the caller: the answer costs a presence sweep. */
  onAlert: () => boolean,
): boolean {
  if (!carriesNeeds(world, ctx.content, e)) {
    // An order stamped before a script froze the settler would otherwise stand for good.
    world.remove(e, NeedOrder);
    return false;
  }
  const gate = limit ?? undefined;
  if (orderedNeed(world, e) === 'piety' && !jobCanPray(ctx.content.jobs, settler.jobType))
    world.remove(e, NeedOrder);
  const ordered = orderedNeed(world, e);
  const needs = needsAfterDraughts(world, ctx, e);
  if (stopToDrink(world, ctx, front, e, DRINK_IN_PLACE_LEVEL)) return true;
  const hunger = needLevel(needs, 'hunger', ctx.tick);
  const fatigue = needLevel(needs, 'fatigue', ctx.tick);
  if (
    pressing(hunger, ordered, 'hunger') &&
    !waitsForDraught(world, ctx, front, e, 'hunger') &&
    seekMeal(
      world,
      ctx,
      e,
      { terrain, settler, here, load, targets, supply, limit, onAlert },
      hunger,
      ordered,
    )
  ) {
    return true;
  }
  if (ordered === 'hunger') noteOrderedMealUnserved(world, ctx, e);

  if (pressing(fatigue, ordered, 'fatigue') && !waitsForDraught(world, ctx, front, e, 'fatigue')) {
    if (maySeek(world, e, ordered, 'fatigue') && !onAlert()) {
      if (sleepAtPost(world, ctx, e, settler)) return true;
      if (sleepAtHome(world, ctx, terrain, e, settler, here, limit)) return true;
      atOrWalk(world, e, here, restingCell(world, ctx, terrain, e, here, spacing, limit), () =>
        startAtomic(
          world,
          e,
          SLEEP_ATOMIC_ID,
          { kind: 'sleep' },
          atomicDuration(ctx.content, settler, SLEEP_ATOMIC_ID),
          e,
        ),
      );
      return true;
    }
  }

  // A trade that does not pray has no prayer rung of its own; a player's order gives it one.
  const piety = world.get(e, SettlerNeeds).piety;
  const prays =
    jobCanPray(ctx.content.jobs, settler.jobType) &&
    pressing(piety, ordered, 'piety') &&
    (ordered === 'piety' || jobNeedsReligion(ctx.content, settler.jobType)) &&
    maySeek(world, e, ordered, 'piety') &&
    !onAlert();
  if (prays) {
    if (prayAtHome(world, ctx, terrain, e, settler, here, limit, spacing)) return true;
    const stands = new Map<Entity, NodeId>();
    const site = nearestPrayerSite(
      targets.bands,
      world,
      terrain,
      here,
      rankFromSpot(limit, here),
      ownerOf(world, e),
      gate,
      undefined,
      (candidate) => {
        const stand = prayerStand(world, ctx, terrain, e, candidate, here, spacing, limit);
        if (stand === null) return false;
        stands.set(candidate, stand);
        return true;
      },
    );
    if (site !== null) {
      const stand = stands.get(site);
      if (stand === undefined) return false;
      spacing.claim(stand);
      atOrWalk(world, e, here, stand, () =>
        startAtomic(
          world,
          e,
          PRAY_ATOMIC_ID,
          { kind: 'pray' },
          atomicDuration(ctx.content, settler, PRAY_ATOMIC_ID),
          site,
        ),
      );
      return true;
    }
    // Nowhere to pray: a human seat's settler falls through to work with its bar or its order standing,
    // and its player hears of it once the bar reaches the level the HUD marks a need at, or at once for
    // an ordered prayer.
    settleUnservedNeedForAi(world, ctx.tick, e, 'piety');
    const player = ownerOf(world, e);
    const marked = ordered === 'piety' || piety >= NEED_CRITICAL_THRESHOLD;
    if (marked && player !== undefined && !isMachinePlayer(world, player)) {
      ctx.events.emit({ kind: 'prayerSiteMissing', entity: e });
    }
  }

  return false;
}

/** What the hunger rung reads about the settler and the planner pass. */
export interface MealSearch {
  readonly terrain: TerrainGraph;
  readonly settler: SettlerIdentity;
  readonly here: NodeId;
  readonly load: { goodType: number; amount: number } | undefined;
  readonly targets: TargetCandidates;
  /** Live pickup claims: food another eater is walking to is left to it, and a walk to a shelf claims
   *  its meal there. */
  readonly supply: SupplyTally;
  /** The settler's signpost confinement; food is only sought inside it. */
  readonly limit: NavigationLimit | null;
  /** Memoized by the caller: the answer costs a presence sweep. */
  readonly onAlert: () => boolean;
}

/**
 * The hunger rung for a settler whose `hunger` presses: carried food, its post's larder, then a walk to
 * the meal {@link chooseMeal} picks. False when nothing in reach feeds it.
 */
function seekMeal(
  world: World,
  ctx: SystemContext,
  e: Entity,
  { terrain, settler, here, load, targets, supply, limit, onAlert }: MealSearch,
  hunger: Fixed,
  ordered: NeedKind | undefined,
): boolean {
  const seek = maySeek(world, e, ordered, 'hunger');
  if (seek && eatCarried(world, ctx, e, settler, load)) return true;
  if (seek && eatAtPost(world, ctx, e, settler)) return true;
  const walks = seek && (hunger >= NEED_CRITICAL_THRESHOLD || !onAlert());
  const food = walks
    ? chooseMeal(targets, world, ctx, supply, terrain, here, rankFromSpot(limit, here), e, limit ?? undefined)
    : null;
  if (food !== null) {
    // The claim covers the walk: an eater that has arrived takes the serving itself.
    if (food.kind === 'store') {
      supply.stampPickupClaim(e, { source: food.store, goodType: food.goodType, amount: MEAL_UNITS });
    } else {
      claimBush(world, e, food.bush);
    }
    const serving: Serving =
      food.kind === 'store'
        ? { kind: 'eat', goodType: food.goodType, from: food.store }
        : { kind: 'forage', bush: food.bush };
    let served = true;
    const serve = (): void => {
      supply.releasePickupClaim(e);
      releaseBushClaim(world, e);
      served = startMeal(world, ctx, e, settler, serving);
    };
    if (food.kind === 'store' && food.atHome) {
      const home = food.store;
      enterBuilding(world, e, home, here, food.cell, () => {
        fillCompanyOnComingHome(world, ctx, e);
        serve();
        if (served) wearLodging(world, ctx, home, e, 'meal');
      });
    } else {
      atOrWalk(world, e, here, food.cell, serve);
    }
    if (served) return true;
  }
  // Hungry with no reachable food, or forbidden to look: a human seat's settler falls through to
  // work while hunger climbs to ONE and the starvation bite drains the pool until food appears. A
  // settler holding its ground never looked, so nothing failed to settle.
  if (walks) settleUnservedNeedForAi(world, ctx.tick, e, 'hunger');
  return false;
}

/**
 * The meals a `MealBreak` took the settler off its orders for: the hunger rung alone, so a nap or a
 * prayer waits for the orders like any other pressing need, run until the bar is sated so one detour
 * lasts. False once it is, or when nothing in reach feeds the settler.
 */
export function planMealBreak(world: World, ctx: SystemContext, e: Entity, meal: MealSearch): boolean {
  if (!carriesNeeds(world, ctx.content, e)) return false;
  const hunger = needLevel(needsAfterDraughts(world, ctx, e), 'hunger', ctx.tick);
  return hunger > NEED_SATED_THRESHOLD && seekMeal(world, ctx, e, meal, hunger, orderedNeed(world, e));
}

/**
 * A computer seat's answer to a need its settler went looking to serve and could not - nothing to eat
 * in reach, no bed, no temple: the bar goes back to the level a served need sits at instead of
 * pinning. Original behavior: a failed need seek sets the failed need's bar to the sated
 * level when the human's player is of the computer type, where a human player's settler gets the
 * warning message instead. A seek the seat
 * forbade starts no task there, so that bar falls to the seat's refill (`lifecycle/needs`).
 */
function settleUnservedNeedForAi(
  world: World,
  tick: number,
  e: Entity,
  need: 'hunger' | 'fatigue' | 'piety',
): void {
  if (needLevel(world.get(e, SettlerNeeds), need, tick) <= NEED_SATED_THRESHOLD) return;
  const player = ownerOf(world, e);
  if (player === undefined || !isMachinePlayer(world, player)) return;
  mutNeeds(world, e, tick)[need] = NEED_SATED_THRESHOLD;
}
