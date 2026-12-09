import {
  AtomicClock,
  addCurrentAtomic,
  atomicElapsed,
  CurrentAtomic,
  FROST_AFTER_THAW,
  FROST_FULL,
  FROST_THAW_PER_TICK,
  FROZEN_TICKS,
  Frost,
  frostAt,
  Health,
  isFrozen,
  Position,
  Settler,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { SystemContext } from '../context.js';
import { ATTACKED_ATOMIC_ID } from '../settlers/atomics/effects/combat/hit/reaction.js';

/**
 * Add `points` of frost to `e`, a living body with a place on the map; one inside a vehicle has none
 * and is out of the cold's reach. Reaching {@link FROST_FULL} freezes it solid where it stands: its
 * clip stops, the flinch clip's occupancy holds it against orders as a stun does, and the movement
 * system holds its route, which it walks on once the ice lets go.
 */
export function chill(world: World, ctx: SystemContext, e: Entity, points: number): void {
  if (points <= 0 || !world.has(e, Settler) || !world.has(e, Position)) return;
  const health = world.tryGet(e, Health);
  if (health !== undefined && health.hitpoints <= 0) return;
  if (isFrozen(world, e)) return;
  const amount = Math.min(FROST_FULL, frostAt(world, e, ctx.tick) + points);
  if (amount < FROST_FULL) {
    world.add(e, Frost, { amount, tick: ctx.tick });
    return;
  }
  world.add(e, Frost, { amount, tick: ctx.tick + FROZEN_TICKS });
  const running = world.tryGet(e, CurrentAtomic);
  const clock = world.tryGet(e, AtomicClock);
  addCurrentAtomic(world, e, {
    atomicId: ATTACKED_ATOMIC_ID,
    duration: FROZEN_TICKS,
    effect: {
      kind: 'frozen',
      ...(running !== undefined && clock !== undefined
        ? {
            pose: {
              atomicId: running.atomicId,
              elapsed: atomicElapsed(clock, ctx.tick),
              duration: running.duration,
              ...(running.clipTicks !== undefined ? { clipTicks: running.clipTicks } : {}),
            },
          }
        : {}),
    },
    targetEntity: null,
    targetTile: null,
  });
}

/** Ticks between two takings of the melt off the frost a body carries. */
const MELT_BEAT_TICKS = 6;

/**
 * Take the melt off every frosted body on the beat, so its pace follows its frost within
 * {@link MELT_BEAT_TICKS} ticks, and drop the frost that is gone. Work scales with the frosted bodies.
 */
export function frostSystem(world: World, ctx: SystemContext): void {
  if (ctx.tick % MELT_BEAT_TICKS !== 0) return;
  for (const e of world.query(Frost)) {
    const frost = world.get(e, Frost);
    if (frost.tick >= ctx.tick) {
      // Ice that let go before its time leaves what a thaw leaves, not a full frost held on.
      if (frost.tick > ctx.tick && !isFrozen(world, e)) {
        world.add(e, Frost, { amount: FROST_AFTER_THAW, tick: ctx.tick });
      }
      continue;
    }
    const amount = frost.amount - (ctx.tick - frost.tick) * FROST_THAW_PER_TICK;
    if (amount > 0) world.add(e, Frost, { amount, tick: ctx.tick });
    else world.remove(e, Frost);
  }
}
