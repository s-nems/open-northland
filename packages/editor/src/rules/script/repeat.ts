import type { Rule } from '@open-northland/data/map-format';

/** The conditions that pace a repeating rule, by index; a rule that does not repeat has neither. */
export interface RepeatTimes {
  readonly pause: number | undefined;
  readonly interval: number | undefined;
}

/**
 * FORMAT.md "Interval and pause": in a repeating rule a `TimeGone` that is the last condition and not
 * the only one is the pause; otherwise the rule's first `TimeGone`, if any, is its interval.
 */
export function repeatTimes({ repeat, conditions }: Rule): RepeatTimes {
  if (repeat !== true) return { pause: undefined, interval: undefined };
  const last = conditions.length - 1;
  if (last > 0 && conditions[last]?.op === 'TimeGone') return { pause: last, interval: undefined };
  const first = conditions.findIndex((line) => line.op === 'TimeGone');
  return { pause: undefined, interval: first < 0 ? undefined : first };
}
