import { TICKS_PER_SECOND } from '../core/loop.js';
import { defineComponent, type Entity, type World } from '../ecs/world.js';

/**
 * Frost on a living body. Chill adds points and the points slow the body
 * ({@link frostDragPct}); at {@link FROST_FULL} it freezes solid for {@link FROZEN_TICKS}, held like a
 * stun, and comes out with {@link FROST_AFTER_THAW} left. Frost below full melts by
 * {@link FROST_THAW_PER_TICK} until none is left. Every number here is an approximation awaiting balance.
 */
export const Frost = defineComponent<{
  /** 0..FROST_FULL as of {@link tick}: the melt since then is not yet taken off, and a body frozen
   *  solid carries the tick its ice lets go, so its frost holds until then. */
  amount: number;
  tick: number;
}>('Frost', 'settlers');

/** A person whose damaging blows and shots chill their target by {@link FROST_BLOW_PCT}, as a carried
 *  frost amulet makes them. */
export const FrostBlows = defineComponent<Record<string, never>>('FrostBlows', 'settlers');

/** Give `e` chilling blows, or take them away. */
export function setFrostBlows(world: World, e: Entity, on: boolean): void {
  if (!on) {
    if (world.has(e, FrostBlows)) world.remove(e, FrostBlows);
  } else if (!world.has(e, FrostBlows)) world.add(e, FrostBlows, {});
}

export const FROST_FULL = 1000;
export const FROST_THAW_PER_TICK = 4;
export const FROZEN_TICKS = 10 * TICKS_PER_SECOND;
export const FROST_AFTER_THAW = FROST_FULL / 2;
/** The percent of its pace a body just short of freezing has lost; less frost takes a concave share. */
export const FROST_DRAG_PCT = 60;
/** Default percent of {@link FROST_FULL} applied per 100% of a target's max hit points dealt. */
export const FROST_BLOW_PCT = 150;
const PERCENT = 100;

/** The frost left of `amount` points `elapsed` ticks after they were recorded. */
export function meltedFrost(amount: number, elapsed: number): number {
  return Math.max(0, amount - Math.max(0, elapsed) * FROST_THAW_PER_TICK);
}

/** `e`'s frost at `tick`, 0..FROST_FULL. */
export function frostAt(world: World, e: Entity, tick: number): number {
  const frost = world.tryGet(e, Frost);
  return frost === undefined ? 0 : meltedFrost(frost.amount, tick - frost.tick);
}

/** The percent of its walking, striking and working pace `amount` points of frost take off a body:
 *  concave (`1 - (1 - t)^2`), so early chill slows sharply and later chill approaches the cap smoothly. */
export function frostDragPct(amount: number): number {
  const clamped = Math.max(0, Math.min(amount, FROST_FULL));
  const rest = FROST_FULL - clamped;
  return Math.floor(((FROST_FULL * FROST_FULL - rest * rest) * FROST_DRAG_PCT) / (FROST_FULL * FROST_FULL));
}

/** Frost points a blow dealing `damage` to a target with `maxHealth` applies at `frostPct` percent of
 *  {@link FROST_FULL} per full health pool. */
export function frostFromDamage(damage: number, maxHealth: number, frostPct: number): number {
  if (damage <= 0 || maxHealth <= 0 || frostPct <= 0) return 0;
  return Math.floor((damage * FROST_FULL * frostPct) / (maxHealth * PERCENT));
}
