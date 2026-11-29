import { z } from 'zod';

// The bounds below are ours: they cap what a map may give one unit of its own.

/** The least and the most hit points of a unit's own pool. */
export const PLACED_HITPOINTS_MIN = 1;
export const PLACED_HITPOINTS_MAX = 1_000_000;
/** The drawn sizes a unit may take, in percent of its look's size: past them its art would crowd or
 *  vanish among the others. */
export const PLACED_SCALE_MIN_PCT = 50;
export const PLACED_SCALE_MAX_PCT = 200;
/** The size a unit draws at without one of its own, in percent. */
export const PLACED_SCALE_FULL_PCT = 100;

/** The share of its hit points a placed building may start with, in percent: at least one, and under
 *  full, which a map leaves out. */
export const PLACED_CONDITION_MIN_PCT = 1;
export const PLACED_CONDITION_FULL_PCT = 100;

/** A unit's own hit point pool. */
export const PlacedHitpoints = z.number().int().min(PLACED_HITPOINTS_MIN).max(PLACED_HITPOINTS_MAX);
/** A unit's own drawn size, in percent of its look's size, about its feet. */
export const PlacedScalePct = z.number().int().min(PLACED_SCALE_MIN_PCT).max(PLACED_SCALE_MAX_PCT);
/** A placed building's condition: the share of its hit points it starts with, under full. */
export const PlacedConditionPct = z
  .number()
  .int()
  .min(PLACED_CONDITION_MIN_PCT)
  .max(PLACED_CONDITION_FULL_PCT - 1);
