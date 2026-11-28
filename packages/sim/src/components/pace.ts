import type { AtomicEffect } from '../core/atomic-effect.js';
import { defineComponent, type Entity, type World } from '../ecs/world.js';
import { Frost, frostDragPct } from './frost.js';

/** What an entity does at a pace of its own. */
export type PacedActivity = 'walk' | 'attack' | 'work';

/** The pace everything runs at unless an {@link ActionPace} says otherwise. */
export const FULL_PACE_PCT = 100;

/**
 * How fast an entity walks, strikes and works, in percent of the full pace: 200 halves the ticks, 50
 * doubles them. An activity it does not name runs at the full pace, and frost slows all three. A step, a swing, a work action and a
 * craft batch each read it once as they start and keep that pace to their end.
 */
export const ActionPace = defineComponent<ActionPaceState>('ActionPace', 'settlers', { simOnly: true });

export type ActionPaceState = { [K in PacedActivity]?: number | undefined };

/** The pace `e` performs `activity` at, in percent: its own, less what the frost on it takes off. */
export function actionPacePct(world: World, e: Entity, activity: PacedActivity): number {
  const own = world.tryGet(e, ActionPace)?.[activity];
  const pace = own !== undefined && own > 0 ? own : FULL_PACE_PCT;
  const frost = world.tryGet(e, Frost);
  if (frost === undefined) return pace;
  return Math.max(1, Math.floor((pace * (FULL_PACE_PCT - frostDragPct(frost.amount))) / FULL_PACE_PCT));
}

/** The whole ticks a span of `ticks` takes at `pacePct`, rounded up so a faster pace never drops below
 *  one tick. */
export function pacedTicks(ticks: number, pacePct: number): number {
  if (pacePct === FULL_PACE_PCT) return ticks;
  return Math.max(1, Math.ceil((ticks * FULL_PACE_PCT) / pacePct));
}

/**
 * The activity whose pace times an atomic started as `kind`, or undefined for one that starts at its
 * clip's length. A craft is left out: its batch owns the pace (`economy/production`) and the craft atomic
 * shows that batch. A stroke's follow-through is the same atomic re-armed, so it keeps the stroke's pace.
 */
export function atomicActivity(kind: AtomicEffect['kind']): PacedActivity | undefined {
  switch (kind) {
    case 'attack':
      return 'attack';
    case 'harvest':
    case 'fish':
    case 'construct':
    case 'repair':
    case 'sow':
    case 'forage':
    case 'water':
    case 'slay':
      return 'work';
    default:
      return undefined;
  }
}
