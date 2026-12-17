import {
  AnimalRunning,
  actionPacePct,
  Engagement,
  ForageClaim,
  Frightened,
  isHeldFast,
  isWildlife,
  MealBreak,
  MoveSpeed,
  MoveStepPeriod,
  NoRegeneration,
  PathFollow,
  PathRoute,
  PickupClaim,
  Position,
  pacedTicks,
  pathLegTicks,
  Rider,
  type RouteStops,
  Settler,
  SettlerNeeds,
  Sheltering,
  stopPoint,
  stopX,
  stopY,
  WalkFacing,
} from '../../components/index.js';
import { type Fixed, fx, ONE, ULP, ZERO } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import { type WalkLegs, walkLegsOf } from '../../inspect/walk-legs.js';
import { DEFAULT_NODE_ROUGHNESS, type NodeId, type TerrainGraph } from '../../nav/terrain/index.js';
import { HALF_COLUMN, HALF_ROW, ROW_STEP, worldDistance } from '../../nav/world-metric.js';
import { trafficCounter } from '../computer-player/traffic.js';
import { BattleFront } from '../conflict/battle-alert.js';
import type { System, SystemContext } from '../context.js';
import { wearWornBoots } from '../equipment/index.js';
import {
  beginDrink,
  chargeBarefootStep,
  drinkDueOnTheWay,
  drinkPressingDraughts,
  NEED_DRIVE_THRESHOLD,
  needLevel,
} from '../lifecycle/needs/index.js';
import { leavesWorkForMeal } from '../orders/meal-break.js';
import { isEdibleFoodIn, locomotionOf } from '../readviews/index.js';
import { anotherSystemOwns, divertsErrand } from '../settlers/action-owner.js';
import { mutFollowKeepingNode, mutWalkerPosition } from '../spatial/node-moves.js';
import { clearNavState, dropPath, onNodeCentre } from './nav-state.js';
import { emptyLegMeasure, measureLeg, stepAlongLeg, stepWalkLeg, type WalkLegRule } from './stepping.js';
import { beginWalkTurn, finishWalkTurn } from './turning.js';
import {
  emptyWalkStepModifiers,
  hasLiveBoots,
  isCarryingGood,
  MAX_STEP_TICKS,
  MIN_STEP_TICKS,
  REFERENCE_STEP_TICKS,
  walkStepModifiersOf,
  walkStepTicks,
} from './walk-cost.js';

/**
 * The most a human advances in one tick, in world-metric column units: the column step, one full row
 * and the longest step a route takes, over the engine's floor on a step cost, rounded up so a floor-cost
 * column step still lands on its last tick. A leg paced under it never touches it, so it only bounds the catch-up after a
 * separation push, keeping the unit-separation impassability bound (`collision/separation.ts`) below the
 * body radius.
 */
export const MAX_STEP_PER_TICK: Fixed = fx.divCeil(ROW_STEP, fx.fromInt(MIN_STEP_TICKS));

/** The reference human pace the separation approximations scale their caps by. */
export const REFERENCE_PACE_PER_TICK: Fixed = fx.div(HALF_COLUMN, fx.fromInt(REFERENCE_STEP_TICKS));

/** The pre-existing fallback for an animal whose row explicitly sets `movespeed` to 0. Rows that omit
 *  `movespeed` receive the content default of 8 before reaching this system. */
const DEFAULT_ANIMAL_TICKS_PER_CELL = 18;
const DEFAULT_ANIMAL_PACE_PER_TICK: Fixed = fx.divCeil(ONE, fx.fromInt(DEFAULT_ANIMAL_TICKS_PER_CELL));

/** Baseline obstruction pace for an unencumbered adult. Obstruction scales this down for a longer
 *  captured leg cost and excludes held turn ticks. */
export const SLOWEST_PACE_PER_TICK: Fixed = fx.div(HALF_ROW, fx.fromInt(MAX_STEP_TICKS));

/** The current walker's leg, measured once per tick and shared by its distance check and its step. */
const leg = emptyLegMeasure();
/** The positions of the stops the current walker walks from and toward. */
const fromPoint = { x: ZERO, y: ZERO };
const targetPoint = { x: ZERO, y: ZERO };
/** {@link walkPacePerTick}'s leg ends. */
const paceFrom = { x: ZERO, y: ZERO };
const paceTo = { x: ZERO, y: ZERO };
/** The rule the current walker's step followed, which its read view's leg announces or derives. */
const rule: WalkLegRule = { toX: ZERO, toY: ZERO, endsAt: undefined, pace: undefined, cap: undefined };
/** The step modifiers of the leg being laid out or paced, read and consumed before the next walker's. */
const stepModifiers = emptyWalkStepModifiers();

/**
 * Advances every {@link PathFollow} walker one tick; dropping the path at the last waypoint is what the
 * planner reads as arrived.
 *
 * A human walks each leg in its step cost (`walkStepTicks`) plus held turn ticks: the cost is fixed when the leg starts
 * from the resistance of the node it leaves and the walker's state then, the position closes the remaining
 * distance in equal shares of the movement ticks left, and the last tick lands on the stop. Turning
 * holds progress for all but its final tick; no acceleration or braking is modelled. A creature with
 * {@link MoveStepPeriod} takes its content-defined ticks per waypoint; an explicit {@link MoveSpeed}
 * advances a fixed world distance each tick.
 */
export const movementSystem: System = (world, ctx) => {
  // An interrupted run can lose its route before this pass; shed the visual gait while it stands.
  for (const e of world.query(AnimalRunning)) {
    if (!world.has(e, PathFollow)) world.remove(e, AnimalRunning);
  }
  const pass: WalkPass = {
    countTraffic: trafficCounter(world, ctx),
    // Asked only by a walker forbidden to regenerate that stops for its mead, so it costs nothing otherwise.
    front: new BattleFront(world, ctx),
    legs: walkLegsOf(world),
    p: { x: ZERO, y: ZERO },
    write: { follow: undefined },
  };
  pass.legs?.beginPass(ctx.tick);
  for (const e of world.query(Position, PathFollow)) {
    walk(world, ctx, pass, e);
    pass.legs?.settle(e);
  }
};

/** What one movement pass shares across its walkers. */
interface WalkPass {
  readonly countTraffic: ReturnType<typeof trafficCounter>;
  readonly front: BattleFront;
  /** The read view's legs, or null while nothing takes the world's snapshots. */
  readonly legs: WalkLegs | null;
  /** The point each walker steps, written back to its Position only when it moved, so a held turn or a
   *  finished route does not log a write. */
  readonly p: { x: Fixed; y: Fixed };
  readonly write: FollowWrite;
}

/** One tick of walker `e`. */
function walk(world: World, ctx: SystemContext, pass: WalkPass, e: Entity): void {
  const { countTraffic, front, legs, p, write } = pass;
  write.follow = undefined;
  // A step no rule of this walker's describes goes to the read view as it stands.
  rule.endsAt = undefined;
  rule.pace = undefined;
  const pf = world.get(e, PathFollow);
  // A stunned or frozen body keeps its route and stands: its leg stops counting until it is let go.
  if (isHeldFast(world, e)) {
    if (pf.legStartedAt !== undefined) {
      const held = writableFollow(world, e, write);
      held.legElapsed = pathLegTicks(pf, ctx.tick - 1);
      held.legStartedAt = undefined;
    }
    return;
  }
  const route = world.get(e, PathRoute);
  const stops = route.nodes;
  const width = route.width;
  const stored = world.get(e, Position);
  // Read with the other components so its fetch overlaps theirs; a leg start re-reads it after turning.
  const facing = world.tryGet(e, WalkFacing);
  p.x = stored.x;
  p.y = stored.y;
  // Whether the walker stands on its stop, read this early so the stop's fetch overlaps the reads
  // below. A human's leg is the one reader and runs once, on the first pass, before anything moves p.
  const first = stops[pf.index];
  const onFirstStop = first !== undefined && stopX(width, first) === p.x && stopY(width, first) === p.y;
  const wild = isWildlife(world, e);
  if (wild) syncAnimalGait(world, ctx, e, pf);
  // Wildlife with source `movespeed = 0` has no period component, but stays on the animal fallback
  // rather than inheriting human terrain, fatigue, equipment and hunger rules.
  const period = world.tryGet(e, MoveStepPeriod)?.ticks;
  const paced = period === undefined && (wild || world.has(e, MoveSpeed));
  const pace = paced ? creaturePace(world, e) : ULP;
  let budget = pace;
  while (true) {
    const targetNode = stops[pf.index];
    if (targetNode === undefined) {
      dropPath(world, e);
      world.remove(e, AnimalRunning);
      break;
    }
    const target = stopPoint(width, targetNode, targetPoint);
    const distance = paced ? measureLeg(p, target, leg) : ULP;
    if (paced) setRule(target, undefined, pace, undefined);
    const arrived = paced
      ? stepAlongLeg(p, target, leg, budget)
      : period === undefined
        ? walkHumanLeg(world, ctx, front, e, pf, write, route, p, target, facing, onFirstStop)
        : walkPeriodicLeg(world, ctx, e, pf, write, route, p, target, period);
    if (p.x !== stored.x || p.y !== stored.y) {
      // A creature's pace left over past a stop is no step of the rule from where it stood.
      const seen = legs === null || legs.seesStep(e, rule, budget === pace);
      const moved = mutWalkerPosition(world, e, stored, p, width, stops[pf.index - 1], targetNode, seen);
      moved.x = p.x;
      moved.y = p.y;
      legs?.stepped(e, rule, seen, p);
    }
    if (!arrived) break;
    const from = stops[pf.index - 1];
    if (countTraffic !== null && !paced && period === undefined && from !== undefined) {
      countTraffic(e, from, targetNode);
    }
    if (pf.index + 1 >= stops.length) {
      if (!paced && period === undefined) {
        chargeNode(
          world,
          ctx,
          e,
          resistanceAt(ctx.terrain, targetNode),
          hasLiveBoots(world, e),
          isCarryingGood(world, e),
        );
      }
      dropPath(world, e);
      world.remove(e, AnimalRunning);
      break;
    }
    // Read views carry the stop a walker without a turn heading faces, so only its advance is logged
    // for them. It stands on `target`, the stop it advances past.
    let next: FollowState;
    if (facing === undefined && !world.has(e, WalkFacing)) {
      const faced = stops[pf.index + 1];
      next = mutFollowKeepingNode(world, e, true);
      write.follow = next;
      next.towardX = faced === undefined ? undefined : stopX(width, faced);
      next.towardY = faced === undefined ? undefined : stopY(width, faced);
    } else next = writableFollow(world, e, write);
    next.index += 1;
    next.legElapsed = 0;
    next.legStartedAt = undefined;
    next.legCost = 0;
    next.legPace = undefined;
    next.departureCharged = undefined;
    if (!paced) break;
    // A creature spends the unused portion of this tick's pace on its next leg. Dropping that
    // remainder at every waypoint made short edges and frequent reroutes slow it down.
    budget = fx.sub(budget, distance);
    if (budget <= 0) break;
  }
}

function setRule(
  target: { readonly x: Fixed; readonly y: Fixed },
  endsAt: number | undefined,
  pace: Fixed | undefined,
  cap: Fixed | undefined,
): void {
  rule.toX = target.x;
  rule.toY = target.y;
  rule.endsAt = endsAt;
  rule.pace = pace;
  rule.cap = cap;
}

/** Change a wild animal's gait at a waypoint boundary, where no leg's captured cost is in flight.
 *  Approximation: the original changes the step rate as soon as an attack or flee task starts, mid-leg
 *  included. */
function syncAnimalGait(
  world: World,
  ctx: SystemContext,
  e: Entity,
  follow: { readonly legCost: number },
): void {
  if (follow.legCost !== 0) return;
  const tribe = world.get(e, Settler).tribe;
  const locomotion = locomotionOf(ctx.content, tribe);
  if (locomotion === null) return;
  const running =
    locomotion.runSpeed > 0 &&
    locomotion.runSpeed !== locomotion.walkSpeed &&
    (world.has(e, Frightened) || world.has(e, Engagement));
  const period = running ? locomotion.runSpeed : locomotion.walkSpeed;
  const current = world.tryGet(e, MoveStepPeriod)?.ticks;
  if (period > 0 && current !== period) world.add(e, MoveStepPeriod, { ticks: period });
  else if (period <= 0 && current !== undefined) world.remove(e, MoveStepPeriod);
  if (running && !world.has(e, AnimalRunning)) world.add(e, AnimalRunning, {});
  else if (!running && world.has(e, AnimalRunning)) world.remove(e, AnimalRunning);
}

type FollowState = NonNullable<(typeof PathFollow)['__value']>;
type WalkFacingState = NonNullable<(typeof WalkFacing)['__value']>;

/** A walker's {@link PathFollow} write handle for the tick, acquired at its first change, so the tick's
 *  field updates log one write. A leg-counter change acquires it unseen, since no read view carries
 *  those; a waypoint advance swaps in the logged handle, which later changes that tick reuse. Neither
 *  moves the walker's node (`mutFollowKeepingNode`). */
interface FollowWrite {
  follow: FollowState | undefined;
}

function writableFollow(world: World, e: Entity, write: FollowWrite): FollowState {
  write.follow ??= mutFollowKeepingNode(world, e, false);
  return write.follow;
}

/** The per-node charge: after pace is read at departure, and once at the terminal destination.
 *  Original behavior: pace updates before shoe/food points are spent, and the charge lands before a
 *  new step and when the destination is reached; a pressing need then reaches for a carried draught. */
function chargeNode(
  world: World,
  ctx: SystemContext,
  e: Entity,
  resistance: number,
  shoes: boolean,
  carrying: boolean,
): void {
  if (shoes) wearWornBoots(world, ctx, e, resistance, carrying);
  else chargeBarefootStep(world, ctx, e, resistance, carrying);
  drinkPressingDraughts(world, ctx, e);
}

function resistanceAt(terrain: TerrainGraph | undefined, node: NodeId | undefined): number {
  return terrain === undefined || node === undefined ? DEFAULT_NODE_ROUGHNESS : terrain.resistanceAt(node);
}

/** The resistance of the node the current leg leaves, a road's included, which paces and shoes it: the
 *  previous stop, or on a route's first leg the stop itself (the walker stands beside it). A mapless sim
 *  walks the default. */
function departureResistance(
  terrain: TerrainGraph | undefined,
  pf: Readonly<FollowState>,
  stops: readonly NodeId[],
): number {
  return resistanceAt(terrain, stops[pf.index > 0 ? pf.index - 1 : 0]);
}

/** One tick of a human's leg; true once it stands on `target`. */
function walkHumanLeg(
  world: World,
  ctx: SystemContext,
  front: BattleFront,
  e: Entity,
  pf: Readonly<FollowState>,
  write: FollowWrite,
  route: Readonly<RouteStops>,
  p: { x: Fixed; y: Fixed },
  target: { x: Fixed; y: Fixed },
  facing: Readonly<WalkFacingState> | undefined,
  onTarget: boolean,
): boolean {
  // A redirect onto the current centre (`onTarget`: p is on `target`) ends even a held turn without
  // inventing another heading.
  if (onTarget) return true;
  let turn = facing;
  if (pf.legCost === 0) {
    if (stopsToDrink(world, ctx, front, e, pf) || stopsForMeal(world, ctx, e, pf)) return false;
    const resistance = departureResistance(ctx.terrain, pf, route.nodes);
    const follow = writableFollow(world, e, write);
    const modifiers = walkStepModifiersOf(world, e, ctx.content, ctx.tick, stepModifiers);
    beginTimedLeg(follow, route, p, target, walkStepTicks(resistance, modifiers));
    // The planned heading is fixed for this leg. Separation can nudge the position across an octant
    // boundary; re-aiming every tick would insert fresh turn holds in the middle of a steady step.
    // The departure charge below spends boots and needs only, so the facing read here still holds.
    const departed = route.nodes[pf.index - 1];
    const from =
      pf.legPace !== undefined || departed === undefined ? p : stopPoint(route.width, departed, fromPoint);
    turn = beginWalkTurn(world, e, from, target);
    if (pf.departureCharged !== true) {
      // Laying the leg and the turn out writes neither boots nor load, so the modifiers still hold.
      chargeNode(world, ctx, e, resistance, modifiers.shoes, modifiers.carrying);
      follow.departureCharged = true;
    }
  }
  // Rotate before the first advancing tick as well as later ones. Moving once and only then holding
  // for the rest of a turn made rapid redirects visibly jerk and left the first step facing sideways.
  if (!finishWalkTurn(world, e, turn)) {
    if (pf.legStartedAt !== undefined) {
      const held = writableFollow(world, e, write);
      held.legElapsed = pathLegTicks(pf, ctx.tick - 1);
      held.legStartedAt = undefined;
    }
    return false;
  }
  return advanceTimedLeg(world, ctx, e, pf, write, p, target, MAX_STEP_PER_TICK);
}

/**
 * Whether `e`, walking where the planner sent it, stops on the stop it stands on to drink its mead
 * ({@link drinkDueOnTheWay}): its walk is dropped and the planner takes it up again once the clip ends.
 * A walk another system owns pauses through its owner instead (`orders/meal-break.ts`, the fight).
 */
function stopsToDrink(
  world: World,
  ctx: SystemContext,
  front: BattleFront,
  e: Entity,
  pf: Readonly<FollowState>,
): boolean {
  if (pf.departureCharged === true) return false;
  // A walker another system owns stops through that owner, which asks the battle alert itself.
  const alert = world.has(e, NoRegeneration) && anotherSystemOwns(world, e) ? null : front;
  const draught = drinkDueOnTheWay(world, ctx, alert, e);
  if (draught === null || anotherSystemOwns(world, e)) return false;
  clearNavState(world, e);
  beginDrink(world, ctx, e, draught);
  return true;
}

/**
 * Whether `e`, walking for its work, drops the walk on the stop it stands on because it is hungry, so the
 * planner sends it to eat, off its own load first ({@link leavesWorkForMeal}). Original behavior: a walker
 * checks its needs on every tenth map position it reaches, unless it carries out a player's command, and
 * breaks its task off for one at the drive level. Here only hunger does, the one need that costs
 * hitpoints, and at every stop. A walk to food goes on.
 */
function stopsForMeal(world: World, ctx: SystemContext, e: Entity, pf: Readonly<FollowState>): boolean {
  // Asked at every stop of every walk, so the bar answers first: few walkers are hungry.
  const needs = world.tryGet(e, SettlerNeeds);
  if (needs === undefined || needLevel(needs, 'hunger', ctx.tick) < NEED_DRIVE_THRESHOLD) return false;
  if (pf.departureCharged === true || divertsErrand(world, e)) return false;
  if (world.has(e, Rider) || world.has(e, Sheltering) || world.has(e, MealBreak)) return false;
  // A leg restarted between two nodes is no stop.
  if (!onNodeCentre(world, e) || walksToFood(world, ctx, e) || !leavesWorkForMeal(world, ctx, e))
    return false;
  clearNavState(world, e);
  return true;
}

/** Whether `e` walks to a bush or to food it has claimed, which it eats once it lifts it hungry. */
function walksToFood(world: World, ctx: SystemContext, e: Entity): boolean {
  if (world.has(e, ForageClaim)) return true;
  const claim = world.tryGet(e, PickupClaim);
  return claim !== undefined && isEdibleFoodIn(ctx.content, claim.goodType);
}

function walkPeriodicLeg(
  world: World,
  ctx: SystemContext,
  e: Entity,
  pf: Readonly<FollowState>,
  write: FollowWrite,
  route: Readonly<RouteStops>,
  p: { x: Fixed; y: Fixed },
  target: { x: Fixed; y: Fixed },
  period: number,
): boolean {
  if (pf.legCost === 0) {
    if (p.x === target.x && p.y === target.y) return true;
    beginTimedLeg(writableFollow(world, e, write), route, p, target, pacedStepPeriod(world, e, period));
  }
  return advanceTimedLeg(world, ctx, e, pf, write, p, target);
}

/** A creature's content step `period` at its own walking pace. */
function pacedStepPeriod(world: World, e: Entity, period: number): number {
  return pacedTicks(period, actionPacePct(world, e, 'walk'));
}

function beginTimedLeg(
  pf: FollowState,
  route: Readonly<RouteStops>,
  p: { x: Fixed; y: Fixed },
  target: { x: Fixed; y: Fixed },
  fullCost: number,
): void {
  pf.legCost = fullCost;
  const plannedFrom = route.nodes[pf.index - 1];
  if (plannedFrom === undefined) return;
  const fromX = stopX(route.width, plannedFrom);
  const fromY = stopY(route.width, plannedFrom);
  if (fromX === p.x && fromY === p.y) return;
  const plannedDistance = worldDistance(fromX, fromY, target.x, target.y);
  if (plannedDistance <= 0) return;
  // Route splices retain the ordinary whole-step pace even when their first leg is a fraction of an
  // edge or extends past one. The partial leg can therefore end before or after its nominal period.
  pf.legPace = fx.divCeil(plannedDistance, fx.fromInt(fullCost));
}

function advanceTimedLeg(
  world: World,
  ctx: SystemContext,
  e: Entity,
  pf: Readonly<FollowState>,
  write: FollowWrite,
  p: { x: Fixed; y: Fixed },
  target: { x: Fixed; y: Fixed },
  maxPerTick?: Fixed,
): boolean {
  let startedAt = pf.legStartedAt;
  if (startedAt === undefined) {
    startedAt = ctx.tick - 1 - pf.legElapsed;
    writableFollow(world, e, write).legStartedAt = startedAt;
  }
  // The equal share of what is left; on the last tick the whole of it, so the walker lands exactly. A
  // push can leave more than the cap to cover, which then delays the arrival but never prevents it.
  if (pf.legPace === undefined) setRule(target, startedAt + pf.legCost, undefined, maxPerTick);
  else
    setRule(
      target,
      undefined,
      maxPerTick !== undefined && pf.legPace > maxPerTick ? maxPerTick : pf.legPace,
      undefined,
    );
  return stepWalkLeg(p, rule, ctx.tick);
}

/** How far `e` advances along its route each tick, or null while it stands. A timed walker between legs is
 *  read at the pace its next leg will start with. */
export function walkPacePerTick(world: World, ctx: SystemContext, e: Entity): Fixed | null {
  const pf = world.tryGet(e, PathFollow);
  const route = world.tryGet(e, PathRoute);
  if (pf === undefined || route === undefined) return null;
  const stops = route.nodes;
  const period = world.tryGet(e, MoveStepPeriod)?.ticks;
  if (period === undefined && (world.has(e, MoveSpeed) || isWildlife(world, e)))
    return creaturePace(world, e);
  if (pf.legPace !== undefined) return pf.legPace;
  const toNode = stops[pf.index];
  if (toNode === undefined) return null;
  const fromNode = stops[pf.index - 1];
  const from =
    pf.legCost === 0
      ? world.get(e, Position)
      : fromNode === undefined
        ? undefined
        : stopPoint(route.width, fromNode, paceFrom);
  if (from === undefined) return null;
  const to = stopPoint(route.width, toNode, paceTo);
  const ticks =
    pf.legCost !== 0
      ? pf.legCost
      : period !== undefined
        ? pacedStepPeriod(world, e, period)
        : walkStepTicks(
            departureResistance(ctx.terrain, pf, stops),
            walkStepModifiersOf(world, e, ctx.content, ctx.tick, stepModifiers),
          );
  return fx.div(worldDistance(from.x, from.y, to.x, to.y), fx.fromInt(ticks));
}

/** A creature's constant pace; a content pace that truncates to 0 ulps never makes progress, so one ULP
 *  keeps such a pace terminating. */
function creaturePace(world: World, e: Entity): Fixed {
  const pace = world.tryGet(e, MoveSpeed)?.perTick ?? DEFAULT_ANIMAL_PACE_PER_TICK;
  return pace > ULP ? pace : ULP;
}
