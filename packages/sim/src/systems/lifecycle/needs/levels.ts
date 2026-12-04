import {
  type NeedDrain,
  type NeedKind,
  type NeedLevels,
  SettlerNeeds,
  type SettlerNeedsState,
  type SettlerNeedsView,
  STANDARD_RULE_PCT,
} from '../../../components/index.js';
import { type Fixed, fx, ONE, ZERO } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import {
  NEED_CRITICAL_THRESHOLD,
  NEED_DRAIN_UNITS_PER_TICK,
  NEED_DRIVE_THRESHOLD,
  NEED_SATED_THRESHOLD,
  needBar,
} from './scale.js';

// A draining bar is stored as its level at `asOf` and derived on read: through tick t it reads
// min(ONE, level + rise(t) - rise(asOf)), where rise(t) is the drain from tick zero through t at the
// bar's rate, truncated once. Measured from tick zero, a rise split at any tick sums to the rise across
// it, so a rebase neither loses nor gains a fraction of a pass. At the standard rate rise(t) is
// t * DRAIN_RISE: exactly what t clamped one-step drains produce, since a stored bar never exceeds ONE.
// The rate is the host's needs rate match rule, which the original does not have.
//
// Every read and write names the tick the drain has run through: `ctx.tick` in a system after the needs
// pass, `ctx.tick - 1` in one before it (the command system), the snapshot's tick outside the sim.

/** The deficit one drain pass adds: {@link NEED_DRAIN_UNITS_PER_TICK} reserve units off the bar. */
export const DRAIN_RISE: Fixed = fx.sub(ZERO, needBar(-NEED_DRAIN_UNITS_PER_TICK));

/**
 * The levels the needs pass rewrites a draining bar at when it rises to them, so a stored bar always sits
 * on the same side of each as the bar it derives to. A reader without the tick, such as a snapshot index
 * predicate, may compare the stored bar against these.
 */
export const NEED_BAND_THRESHOLDS: readonly Fixed[] = [
  NEED_SATED_THRESHOLD,
  NEED_DRIVE_THRESHOLD,
  NEED_CRITICAL_THRESHOLD,
  ONE,
];

function drains(drain: NeedDrain, need: NeedKind): boolean {
  if (drain === 'none' || need === 'piety') return false;
  return drain === 'all' || need !== 'enjoyment';
}

/** The percent of the standard drain `needs` rises at. */
function drainPctOf(needs: SettlerNeedsView): number {
  return needs.drainPct ?? STANDARD_RULE_PCT;
}

/** The deficit the drain adds from tick zero through the pass of `tick` at `pct` percent of the
 *  standard rate. */
function riseThrough(tick: number, pct: number): Fixed {
  return fx.div(fx.mulInt(DRAIN_RISE, tick * pct), fx.fromInt(STANDARD_RULE_PCT));
}

/** The deficit the drain passes after tick `from` through tick `to` add to `needs`' bars. */
function riseBetween(needs: SettlerNeedsView, from: number, to: number): Fixed {
  const pct = drainPctOf(needs);
  return fx.sub(riseThrough(to, pct), riseThrough(from, pct));
}

/** The {@link SettlerNeedsState.drainPct} the needs pass stores for bars under `drain` in a match whose
 *  needs rate is `ratePct`: absent while nothing drains and at the standard rate. */
export function storedDrainPct(drain: NeedDrain, ratePct: number): number | undefined {
  return drain === 'none' || ratePct === STANDARD_RULE_PCT ? undefined : ratePct;
}

/** `need`'s bar once the drain pass of tick `drainedThrough` has run. A read before the stored tick sees
 *  the stored bar. */
export function needLevel(needs: SettlerNeedsView, need: NeedKind, drainedThrough: number): Fixed {
  const stored = needs[need];
  if (drainedThrough <= needs.asOf || !drains(needs.drain, need)) return stored;
  const risen = fx.add(stored, riseBetween(needs, needs.asOf, drainedThrough));
  return risen > ONE ? ONE : risen;
}

/** All four bars at `drainedThrough`, for a reader that shows them together. */
export function needLevels(needs: SettlerNeedsView, drainedThrough: number): NeedLevels {
  return {
    hunger: needLevel(needs, 'hunger', drainedThrough),
    fatigue: needLevel(needs, 'fatigue', drainedThrough),
    piety: needs.piety,
    enjoyment: needLevel(needs, 'enjoyment', drainedThrough),
  };
}

/** Store the bars as they stand at `drainedThrough` in a component already acquired for writing. */
function rebaseNeeds(s: SettlerNeedsState, drainedThrough: number): void {
  if (drainedThrough <= s.asOf) return;
  s.hunger = needLevel(s, 'hunger', drainedThrough);
  s.fatigue = needLevel(s, 'fatigue', drainedThrough);
  s.enjoyment = needLevel(s, 'enjoyment', drainedThrough);
  s.asOf = drainedThrough;
}

/** Acquire `e`'s bars for writing, stored as they stand at `drainedThrough`, so a field read or written
 *  through the result is the current bar. */
export function mutNeeds(world: World, e: Entity, drainedThrough: number): SettlerNeedsState {
  const s = world.mut(e, SettlerNeeds);
  rebaseNeeds(s, drainedThrough);
  return s;
}

/** Whether the drain pass of `tick` raises one of the bars onto a {@link NEED_BAND_THRESHOLDS} level. */
export function drainReachesBand(needs: SettlerNeedsView, tick: number): boolean {
  if (tick <= needs.asOf || needs.drain === 'none') return false;
  const risenBefore = riseBetween(needs, needs.asOf, tick - 1);
  const step = riseBetween(needs, tick - 1, tick);
  return (
    risesOntoBand(needs.hunger, risenBefore, step) ||
    risesOntoBand(needs.fatigue, risenBefore, step) ||
    (needs.drain === 'all' && risesOntoBand(needs.enjoyment, risenBefore, step))
  );
}

/** The tick of the first drain pass at or after `fromTick` that raises one of the bars onto a band
 *  threshold, the next tick {@link drainReachesBand} holds; infinite when no draining bar is short of ONE. */
export function nextBandTick(needs: SettlerNeedsView, fromTick: number): number {
  if (needs.drain === 'none') return Number.POSITIVE_INFINITY;
  const before = Math.max(needs.asOf, fromTick - 1);
  let tick = Math.min(bandTick(needs, needs.hunger, before), bandTick(needs, needs.fatigue, before));
  if (needs.drain === 'all') tick = Math.min(tick, bandTick(needs, needs.enjoyment, before));
  return tick;
}

/** The tick whose pass raises a bar of `needs` stored at `stored` onto the lowest threshold above where
 *  the passes through `before` leave it. */
function bandTick(needs: SettlerNeedsView, stored: Fixed, before: number): number {
  const from = fx.add(stored, riseBetween(needs, needs.asOf, before));
  let target = Number.POSITIVE_INFINITY;
  for (const threshold of NEED_BAND_THRESHOLDS) {
    if (threshold > from && threshold < target) target = threshold;
  }
  if (target === Number.POSITIVE_INFINITY) return target;
  // The rise through the crossing tick, counted from tick zero; the guess is corrected against the
  // forward rise itself, so the crossing tick and {@link drainReachesBand} never disagree.
  const pct = drainPctOf(needs);
  const wanted = riseThrough(needs.asOf, pct) + (target - stored);
  let tick = Math.max(before + 1, Math.ceil((wanted * STANDARD_RULE_PCT) / (DRAIN_RISE * pct)));
  while (riseThrough(tick, pct) < wanted) tick++;
  while (tick - 1 > before && riseThrough(tick - 1, pct) >= wanted) tick--;
  return tick;
}

/** Whether a pass adding `step` raises a bar stored at `stored`, already risen by `risenBefore`, onto a
 *  band threshold. Every threshold is at most ONE, so the unclamped rise compares the same as the
 *  clamped. */
function risesOntoBand(stored: Fixed, risenBefore: Fixed, step: Fixed): boolean {
  const from = fx.add(stored, risenBefore);
  if (from >= ONE) return false;
  const to = fx.add(from, step);
  for (const threshold of NEED_BAND_THRESHOLDS) {
    if (from < threshold && to >= threshold) return true;
  }
  return false;
}
