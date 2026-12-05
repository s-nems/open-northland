import {
  Health,
  type NeedDrain,
  type NeedKind,
  needsEnabled,
  needsRatePct,
  ownerOf,
  Person,
  Settler,
  SettlerNeeds,
  type SettlerNeedsView,
  type SettlerView,
} from '../../../components/index.js';
import { type Fixed, ONE, ZERO } from '../../../core/fixed.js';
import type { Rng } from '../../../core/rng.js';
import type { Entity, World } from '../../../ecs/world.js';
import { handlerTurn, mapAiSeatOnTurn } from '../../ai-shared/cadence.js';
import { isInvulnerableHuman } from '../../conflict/invulnerable.js';
import type { System, SystemContext } from '../../context.js';
import { woundBearer } from '../../equipment/index.js';
import { isFighter, trySettlerIdentity } from '../../readviews/index.js';
import { wakeHumanIdler } from '../../settlers/planner/idle-replan.js';
import { carriedDrain, carriesNeeds, frozenInCart, settlerCarriesNeeds } from './drain-class.js';
import { drainReachesBand, mutNeeds, needLevel, storedDrainPct } from './levels.js';
import { applyNeedUnits, NEED_CRITICAL_THRESHOLD, NEED_RESERVE_UNITS, needBar } from './scale.js';
import { type NeedsWake, needsWakeOf } from './wake.js';
import { woundedPersonsOf } from './wounded.js';

/** The spread of a settler's starting deficit, half a bar, so a map opens with varied satisfaction instead
 *  of everyone identically full. Authored: per-settler starting needs are below the readable data. */
export const NEED_INIT_SPREAD_UNITS = NEED_RESERVE_UNITS / 2;

/** One seeded starting deficit in `[0, NEED_INIT_SPREAD_UNITS)` reserve units. */
export function rollInitialNeed(rng: Rng): Fixed {
  return needBar(rng.int(NEED_INIT_SPREAD_UNITS));
}

/**
 * A barefoot step's hunger, at departure or terminal arrival: without live boots, the walker's
 * food bar loses that many reserve units, twice as many while hauling a good. The shoes' other promise
 * in the manual ("uses up less energy"). Original behavior: on reaching a new map position, a spent or
 * absent shoe condition sends `roughness << carrying` off the food field instead of the pair, on the same
 * 10000-unit bar the level table names, for an adult whose needs are not frozen. The sim also retains
 * {@link carriesNeeds}'s hero and non-settler-tribe exemptions, beyond the original's age and script
 * gates.
 */
export function chargeBarefootStep(
  world: World,
  ctx: SystemContext,
  e: Entity,
  roughness: number,
  carrying: boolean,
): void {
  if (roughness === 0 || !needsEnabled(world) || !carriesNeeds(world, ctx.content, e)) return;
  const s = mutNeeds(world, e, ctx.tick);
  s.hunger = applyNeedUnits(s.hunger, -(carrying ? roughness * CARRYING_HUNGER_FACTOR : roughness));
}

/** A hauled good doubles a barefoot step's hunger (`roughness << 1`). */
const CARRYING_HUNGER_FACTOR = 2;

/** Hitpoints a grown settler loses each tick while its food sits at zero. Original behavior. */
export const STARVATION_HITPOINTS_PER_TICK = 2;
/** Hitpoints any other settler below its max regains each tick. Original behavior. */
export const REGENERATION_HITPOINTS_PER_TICK = 1;

/** Original behavior: a person is near death at 720 of its 5000 hitpoints, and the original's one larger
 *  pool, 20000, keeps the same share, 144 per mille. */
export const NEAR_DEATH_PER_MILLE = 144;
const PER_MILLE = 1000;

/** Whether a living person with `hitpoints` of a `max` pool is near death, the state the original warns
 *  its player about when the person carries no healing draught to save itself with. */
export function isNearDeath(hitpoints: number, max: number): boolean {
  return hitpoints > 0 && hitpoints * PER_MILLE <= max * NEAR_DEATH_PER_MILLE;
}

/**
 * The rise half of settler needs, plus the hitpoint step. `piety` is not touched here: it climbs only
 * through authored production events and falls with a prayer or a temple's blessing.
 *
 * Only a grown settler of a trading tribe carries needs. Original behavior for the age gate: neither
 * the per-tick drain nor the urgent-need check applies unless the human is an adult, so the child
 * eat and sleep clips `tribetypes.ini` binds (`setatomic 3/4 8/10`) are ones a child is played, never ones
 * it seeks. A person of a recorded tribe that is no civilization is skipped on an approximation: the maps
 * place the monster tribes as a seat's soldiers no building can employ, so their bars would only ever pin.
 *
 * Hitpoints move for everyone, fed or not: a settler whose hunger has pinned loses them until it eats or
 * the pool empties, and any other wounded settler regains them. With the needs rule off nobody hungers,
 * so everyone regains them as a fed settler does.
 *
 * With needs on, the pass reads only the persons {@link NeedsWake} names; for any other the pass is a no-op.
 */
export const needsSystem: System = (world, ctx) => {
  const wake = needsWakeOf(world);
  if (!needsEnabled(world)) {
    wake.invalidate();
    // Nobody hungers, so only the wounded move: the pass reads them alone.
    for (const e of woundedPersonsOf(world)) {
      if (!frozenInCart(world, ctx.content, e)) stepHealth(world, ctx, e, undefined, undefined);
    }
    return;
  }
  const refilling = seatRefillingAt(world, ctx.tick);
  const ratePct = needsRatePct(world);
  const visits = wake.take(ctx.tick, ctx.content, refilling !== null);
  if (visits === null) {
    // Ascending id like the wake list, so a restored world's first pass writes in the live one's order.
    for (const e of world.canonicalQuery(Person)) passPerson(world, ctx, e, refilling, ratePct);
  } else {
    // Indexed: `for...of` over the list allocates an iterator result per visit on this path.
    for (let i = 0; i < visits.length; i++) {
      const e = visits[i];
      if (e !== undefined) passPerson(world, ctx, e, refilling, ratePct);
    }
  }
  wake.settle(ctx.tick, ctx.content, visits === null);
};

/** One person's pass: the cart freeze, a seat's refill, the drain at the match's `ratePct`, then the
 *  hitpoint step. */
function passPerson(
  world: World,
  ctx: SystemContext,
  e: Entity,
  refilling: number | null,
  ratePct: number,
): void {
  const before = ctx.tick - 1;
  if (frozenInCart(world, ctx.content, e)) {
    stopDrain(world, e, before);
    return;
  }
  if (refilling !== null && ownerOf(world, e) === refilling) refillCriticalNeeds(world, ctx, e, before);
  const settler = trySettlerIdentity(world, ctx.content, e);
  const carries = settler !== undefined && settlerCarriesNeeds(world, ctx.content, e, settler);
  const drain: NeedDrain = carries ? carriedDrain(ctx.content, settler) : 'none';
  const held = world.tryGet(e, SettlerNeeds);
  // Read before the drain rewrites the bars: the needs rungs fire at a band threshold.
  const reachesBand = carries && held !== undefined && drainReachesBand(held, ctx.tick);
  const needs = drainNeeds(world, ctx.tick, e, drain, ratePct);
  if (reachesBand) wakeHumanIdler(world, e);
  stepHealth(world, ctx, e, carries ? needLevel(needs, 'hunger', ctx.tick) : undefined, settler);
}

/**
 * Switch the needs rule off: every person's bars stand full and stop draining until the rule is on
 * again, so nothing that reads a bar (the eat, sleep and pray drives, a tired walk, a draught, a
 * collapse) acts on a level left over from before. A reserve banked above full is kept.
 */
export function sateEveryNeed(world: World, drainedThrough: number): void {
  for (const e of world.query(SettlerNeeds)) {
    const needs = world.get(e, SettlerNeeds);
    if (needs.drain === 'none' && !NEED_BARS.some((bar) => needs[bar] > ZERO)) continue;
    const s = mutNeeds(world, e, drainedThrough);
    s.drain = 'none';
    s.drainPct = undefined;
    for (const bar of NEED_BARS) if (s[bar] > ZERO) s[bar] = ZERO;
  }
}

const NEED_BARS: readonly NeedKind[] = ['hunger', 'fatigue', 'piety', 'enjoyment'];

/** Store `e`'s bars as of `drainedThrough` and stop their drain, leaving them unwritten when it stands. */
function stopDrain(world: World, e: Entity, drainedThrough: number): void {
  const needs = world.tryGet(e, SettlerNeeds);
  if (needs === undefined || needs.drain === 'none') return;
  const s = mutNeeds(world, e, drainedThrough);
  s.drain = 'none';
  s.drainPct = undefined;
}

/**
 * Handler turns between one computer seat's refills. Original behavior: the scripted AI handler
 * on every twelfth of its turns writes a full bar over every food and stamina bar of the seat's
 * soldiers and heroes that has dropped below the critical mark (it covers the seat's soldiers, heroes
 * and vehicle commanders). A civilian of the seat is left to its own seeking.
 * A bar sits below the critical mark for at most the minute before its seat's turn.
 */
export const AI_NEED_REFILL_TURNS = 12;

/** The computer seat whose refill lands on `tick`, or null on a tick that is no seat's. */
function seatRefillingAt(world: World, tick: number): number | null {
  if (handlerTurn(tick) % AI_NEED_REFILL_TURNS !== 0) return null;
  return mapAiSeatOnTurn(world, tick);
}

/** The refill itself: a fighter's hunger and fatigue only, written over whatever gate would otherwise
 *  hold the bar, as the original sets the bars directly. Company and piety are left to fall. Reads the bars
 *  before this tick's drain. */
function refillCriticalNeeds(world: World, ctx: SystemContext, e: Entity, drainedThrough: number): void {
  const settler = world.tryGet(e, Settler);
  if (settler === undefined || !isFighter(world, ctx.content, e)) return;
  const needs = world.get(e, SettlerNeeds);
  const hungry = needLevel(needs, 'hunger', drainedThrough) > NEED_CRITICAL_THRESHOLD;
  const tired = needLevel(needs, 'fatigue', drainedThrough) > NEED_CRITICAL_THRESHOLD;
  if (!hungry && !tired) return;
  const s = mutNeeds(world, e, drainedThrough);
  if (hungry) s.hunger = ZERO;
  if (tired) s.fatigue = ZERO;
}

/**
 * Run this tick's drain pass over `e`: a changed drain or rate stores the bars as they stood before it,
 * and a bar the pass raises onto a band threshold is stored as it now stands; every other tick leaves the
 * component unwritten, its bars derived from the stored ones. Hands back the bars for the hitpoint step.
 */
function drainNeeds(
  world: World,
  tick: number,
  e: Entity,
  drain: NeedDrain,
  ratePct: number,
): SettlerNeedsView {
  let needs = world.get(e, SettlerNeeds);
  const drainPct = storedDrainPct(drain, ratePct);
  if (needs.drain !== drain || needs.drainPct !== drainPct) {
    const s = mutNeeds(world, e, tick - 1);
    s.drain = drain;
    s.drainPct = drainPct;
    needs = s;
  }
  return drainReachesBand(needs, tick) ? mutNeeds(world, e, tick) : needs;
}

/**
 * One hitpoint step: starvation for a grown settler whose hunger has pinned, healing for anyone else below
 * a full pool. Intentional deviation from the original: a jobless settler never starves, since the eat
 * drive lives in the job planner, which skips it, so nothing could feed it. The 0-HP reap is
 * CleanupSystem's.
 */
function stepHealth(
  world: World,
  ctx: SystemContext,
  e: Entity,
  hunger: Fixed | undefined,
  settler: SettlerView | undefined,
): void {
  const health = world.tryGet(e, Health);
  if (health === undefined || health.hitpoints <= 0) return;
  if (hunger === ONE && settler?.jobType !== null) {
    if (isInvulnerableHuman(world, ctx.content, e)) return;
    woundBearer(world, ctx, e, STARVATION_HITPOINTS_PER_TICK);
    return;
  }
  if (health.hitpoints >= health.max) return;
  world.mut(e, Health).hitpoints = Math.min(health.max, health.hitpoints + REGENERATION_HITPOINTS_PER_TICK);
}
