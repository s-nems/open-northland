import type { CounterComparison } from '@open-northland/data';
import type { Rng } from '../../../core/rng.js';

/** The whole a chance condition's percent is a share of. */
const CHANCE_WHOLE_PCT = 100;

/** Whether `counter` compares to `value` as `comparison` asks; unknown for a counter the script lacks. */
export function counterHolds(
  counter: number | undefined,
  comparison: CounterComparison,
  value: number,
): boolean | undefined {
  if (counter === undefined) return undefined;
  switch (comparison) {
    case 'atLeast':
      return counter >= value;
    case 'atMost':
      return counter <= value;
    case 'equal':
      return counter === value;
  }
}

/** Our condition: one draw from the match's generator per judging, holding `chancePct` times in a
 *  hundred. */
export function chanceHolds(rng: Rng, chancePct: number): boolean {
  return rng.int(CHANCE_WHOLE_PCT) < chancePct;
}
