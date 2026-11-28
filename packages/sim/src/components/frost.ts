import { TICKS_PER_SECOND } from '../core/loop.js';
import { defineComponent, type Entity, type World } from '../ecs/world.js';

/**
 * Frost on a living body, an Open Northland addition. Chill adds points and the points slow the body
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

export const FROST_FULL = 1000;
export const FROST_THAW_PER_TICK = 4;
export const FROZEN_TICKS = 30 * TICKS_PER_SECOND;
export const FROST_AFTER_THAW = FROST_FULL / 2;
/** The percent of its pace a body just short of freezing has lost; less frost takes a like share. */
export const FROST_DRAG_PCT = 60;

/** The frost left of `amount` points `elapsed` ticks after they were recorded. */
export function meltedFrost(amount: number, elapsed: number): number {
  return Math.max(0, amount - Math.max(0, elapsed) * FROST_THAW_PER_TICK);
}

/** `e`'s frost at `tick`, 0..FROST_FULL. */
export function frostAt(world: World, e: Entity, tick: number): number {
  const frost = world.tryGet(e, Frost);
  return frost === undefined ? 0 : meltedFrost(frost.amount, tick - frost.tick);
}

/** The percent of its walking, striking and working pace `amount` points of frost take off a body. */
export function frostDragPct(amount: number): number {
  return Math.floor((Math.min(amount, FROST_FULL) * FROST_DRAG_PCT) / FROST_FULL);
}
