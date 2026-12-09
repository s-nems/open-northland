import {
  AtomicClock,
  addCurrentAtomic,
  CurrentAtomic,
  Engagement,
  isFrozen,
  MealBreak,
  NeedOrder,
  PlayerOrder,
  removeCurrentAtomic,
  type SettlerIdentity,
  Vehicle,
} from '../../../../../../components/index.js';
import { TICKS_PER_SECOND } from '../../../../../../core/loop.js';
import type { Entity, World } from '../../../../../../ecs/world.js';
import { chill } from '../../../../../conflict/frost.js';
import type { SystemContext } from '../../../../../context.js';
import { clearNavState, isTravelling } from '../../../../../movement/nav-state.js';
import {
  atomicDuration,
  boundAtomicAnimation,
  clipClockAt,
  eventTickWithin,
} from '../../../../../readviews/animations.js';
import {
  isInterruptibleAtomic,
  stanceFights,
  stanceMode,
  trySettlerIdentity,
} from '../../../../../readviews/index.js';

/**
 * The flinch slot, the original's `setatomic <job> 82 "..._attacked"` binding in
 * `DataCnmd/tribetypes12/tribetypes.ini`. A class flinches only when its `(tribe, job)` binds this row: of
 * the playable civilizations that is the civilian classes, plus the monster tribes' creature-soldiers. The
 * atomic carries an `idle` effect, so the flinch is purely occupancy.
 */
export const ATTACKED_ATOMIC_ID = 82;

/**
 * One deferred reaction of a struck survivor, applied only after the hit loop: the flinch clip its class
 * binds, or - for a class with no flinch of its own - the end of what the blow interrupted. A sleeper
 * wakes; a fighting unit walking an errand of its own drops the errand, so the next planner tick leaves it
 * standing where the CombatSystem can fight back with it. A critical hit can break the victim's own swing
 * and stun it.
 */
export type PendingHitReaction =
  | { readonly kind: 'flinch'; readonly victim: Entity; readonly duration: number }
  | { readonly kind: 'wake'; readonly victim: Entity }
  | { readonly kind: 'stun'; readonly victim: Entity }
  | { readonly kind: 'halt'; readonly victim: Entity }
  | { readonly kind: 'chill'; readonly victim: Entity; readonly points: number };

/**
 * Apply each struck survivor's reaction, deferred past the hit pass's own loop. Touching the atomic store
 * that pass iterates would let a victim visited later advance its own fresh clip the same tick, coupling
 * the result to iteration order; deferring makes the flinch begin advancing the next tick. Chill runs
 * first so a freezing blow captures the victim's pre-hit pose and takes precedence over flinch or stun.
 */
export function applyPendingHitReactions(
  world: World,
  ctx: SystemContext,
  pending: readonly PendingHitReaction[],
): void {
  for (const reaction of pending) {
    if (reaction.kind === 'chill') chill(world, ctx, reaction.victim, reaction.points);
  }
  for (const reaction of pending) {
    if (reaction.kind === 'chill') continue;
    if (isFrozen(world, reaction.victim)) continue;
    if (reaction.kind === 'wake') {
      removeCurrentAtomic(world, reaction.victim);
      continue;
    }
    if (reaction.kind === 'halt') {
      clearNavState(world, reaction.victim);
      continue;
    }
    // A stun takes the place of the swing it broke; a class with no flinch clip stands through it.
    const stunned = reaction.kind === 'stun';
    addCurrentAtomic(world, reaction.victim, {
      atomicId: ATTACKED_ATOMIC_ID,
      duration: stunned ? CRITICAL_STUN_TICKS : reaction.duration,
      effect: stunned ? { kind: 'stunned' } : { kind: 'idle' },
      targetEntity: null,
      targetTile: null,
    });
  }
}

/**
 * Decide how a struck survivor reacts and collect it for {@link applyPendingHitReactions}.
 *
 * Interruptibility is checked here, at the hit, not at the deferred apply. A victim mid-swing or already
 * mid-flinch is `interruptable 0` in the data and is not re-staggered, so there is no stunlock. A blow ends
 * a sleep whatever the data says about the clip, and whoever the sleeper is: no stance, order or missing
 * flinch binding makes being cut down in one's sleep sensible behavior. A victim on the move does not
 * flinch: the clip stands still while the walk carries the body on, which reads as sliding, and it would
 * hold back the order or run that keeps it moving. Whether the original stops a walker for its flinch is
 * unconfirmed.
 */
export function collectHitReaction(
  world: World,
  ctx: SystemContext,
  target: Entity,
  pending: PendingHitReaction[],
): void {
  const victim = trySettlerIdentity(world, ctx.content, target);
  if (victim === undefined) return;
  const current = world.tryGet(target, CurrentAtomic);
  const staggerAnim = boundAtomicAnimation(ctx.content, victim, ATTACKED_ATOMIC_ID);
  if (staggerAnim !== undefined && !isTravelling(world, target) && interruptible(ctx, victim, current)) {
    pending.push({
      kind: 'flinch',
      victim: target,
      duration: atomicDuration(ctx.content, victim, ATTACKED_ATOMIC_ID),
    });
    return;
  }
  if (current?.effect.kind === 'sleep') {
    pending.push({ kind: 'wake', victim: target });
    return;
  }
  if (walksItsOwnErrand(world, ctx, target)) pending.push({ kind: 'halt', victim: target });
}

const PERCENT = 100;
/** How long a victim whose swing a critical hit broke stands stunned: three seconds (owner ruling). */
export const CRITICAL_STUN_TICKS = 3 * TICKS_PER_SECOND;
/** The stun's chance in percent before the blow's share of hitpoints is added. */
export const CRITICAL_STUN_BASE_PCT = 30;

/**
 * A critical hit's chance to break the swing its surviving victim has in flight, which then never lands,
 * and stun the victim for {@link CRITICAL_STUN_TICKS}. Our rule, not the original's: the chance in percent
 * is {@link CRITICAL_STUN_BASE_PCT} plus the share of the victim's full hitpoints the blow took, rounded
 * down, and it is drawn only for a victim whose swing still has a blow ahead, so a stunned victim is not
 * stunned again. A swing landing this very tick still lands. A person or a beast can lose its swing, a
 * vehicle never (owner ruling).
 */
export function collectCriticalSwingBreak(
  world: World,
  ctx: SystemContext,
  target: Entity,
  damage: number,
  maxHealth: number,
  pending: PendingHitReaction[],
): void {
  if (damage <= 0 || maxHealth <= 0 || world.has(target, Vehicle)) return;
  if (!swingHasBlowAhead(world, ctx, target)) return;
  const share = Math.floor((damage * PERCENT) / maxHealth);
  if (ctx.rng.int(PERCENT) < CRITICAL_STUN_BASE_PCT + share) {
    pending.push({ kind: 'stun', victim: target });
  }
}

function swingHasBlowAhead(world: World, ctx: SystemContext, target: Entity): boolean {
  const swing = world.tryGet(target, CurrentAtomic);
  const clock = world.tryGet(target, AtomicClock);
  if (swing === undefined || clock === undefined || swing.effect.kind !== 'attack') return false;
  // A pending clock may or may not have met this tick's executor yet; counting the tick as run errs toward
  // leaving the swing alone.
  const elapsed = 'startedAt' in clock ? ctx.tick - clock.startedAt : clock.pendingElapsed + 1;
  const duration = Math.max(1, swing.duration);
  const frames = swing.effect.hitFrames;
  if (frames === undefined) return elapsed < duration;
  const played = clipClockAt(swing, elapsed);
  const clipSpan = swing.clipTicks ?? duration;
  for (let i = 0; i < frames.length; i++) {
    if (eventTickWithin(frames[i] as number, clipSpan) > played) return true;
  }
  return false;
}

/**
 * Whether the struck victim is walking an errand of its own that being attacked should end. A fleeing or
 * ignoring unit keeps going, which is what those stances mean; a chase belongs to the CombatSystem, which
 * re-aims it rather than shedding it; a walk the player ordered - a march or a meal - is the player's to
 * end; and a meal break walks out of a fight on purpose. What is left is the settler's own errand, and the
 * CombatSystem leaves a walker alone, so without this a soldier crossing a battle on its way to a bed
 * takes blows the whole way without turning round.
 *
 * A melee blow lands in the AtomicSystem, before the CombatSystem's pass, so the victim is already standing
 * when combat looks at it. An arrow lands after that pass, so an errand another drive re-issues the next
 * tick is only interrupted where that drive holds off too, as the battle alert holds off the needs rungs.
 */
function walksItsOwnErrand(world: World, ctx: SystemContext, target: Entity): boolean {
  if (!isTravelling(world, target) || world.has(target, Engagement)) return false;
  if (world.has(target, PlayerOrder) || world.has(target, NeedOrder) || world.has(target, MealBreak)) {
    return false;
  }
  return stanceFights(stanceMode(world, ctx.content, target));
}

/** Whether the clip the victim is running gives way to a flinch. An action with no timing record is treated
 *  as non-interruptible rather than preempted. */
function interruptible(
  ctx: SystemContext,
  victim: SettlerIdentity,
  current: { readonly atomicId: number } | undefined,
): boolean {
  if (current === undefined) return true;
  const currentAnim = boundAtomicAnimation(ctx.content, victim, current.atomicId);
  return currentAnim !== undefined && isInterruptibleAtomic(ctx.content, currentAnim);
}
