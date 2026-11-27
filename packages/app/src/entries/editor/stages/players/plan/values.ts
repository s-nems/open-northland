import type { ScriptDocument } from '@open-northland/data/map-format';
import {
  combinedIndex,
  type PlanCondition,
  type PlanTask,
  SIGNAL_FIELD,
  SOLDIER_STANCE_FIELD,
} from '@open-northland/editor/players';

/** What field `field` of `row` holds as its slot's popover reads it: one reference of a combined
 *  condition, an attack's stance, the signal of an `onExternal` condition's slot, else the field. */
export function heldValue(row: PlanCondition | PlanTask, field: string, script: ScriptDocument): unknown {
  const joined = combinedIndex(field);
  if (joined !== null) return row.kind === 'onConditions' ? row.slots[joined] : undefined;
  if (field === SIGNAL_FIELD && 'slot' in row)
    return script.signals.find((signal) => signal.slot === row.slot)?.id;
  return Reflect.get(row, field === SOLDIER_STANCE_FIELD ? 'stance' : field);
}

/** The whole seconds a time popover shows for `ticks`, the nearest. */
export const shownSeconds = (ticks: number, ticksPerSecond: number): number =>
  Math.round(ticks / ticksPerSecond);

/** The ticks `seconds` typed into a time popover store: the ticks the field holds while the seconds
 *  are those it shows, so a time nobody changed keeps ticks that are no whole second. */
export function typedTicks(seconds: number, held: unknown, ticksPerSecond: number): number {
  return typeof held === 'number' && shownSeconds(held, ticksPerSecond) === seconds
    ? held
    : seconds * ticksPerSecond;
}
