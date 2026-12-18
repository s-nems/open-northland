import type { components, PlayerHistoryView, PlayerLedger } from '@open-northland/sim';
import type { SeatPerson } from '../../seat-people.js';

/** The people counters the summary line writes, alike in the history and the ledger. */
type PeopleCount = 'settlersBorn' | 'humansDied';

/** A cumulative history total's growth over the view: from the game's start when the view starts
 *  there, else from its first sample. Before the first sample, the ledger's count so far. */
export function grownOver(
  stats: {
    readonly fromTick: number;
    readonly history: PlayerHistoryView;
    readonly ledger: Pick<PlayerLedger, PeopleCount>;
  },
  total: PeopleCount,
): number {
  const series = stats.history.totals[total];
  const last = series.at(-1);
  if (last === undefined) return stats.ledger[total];
  return last - (stats.fromTick === 0 ? 0 : (series[0] ?? 0));
}

/** The population chart's layers, bottom up, and its reference line: the people living in a home. */
export const POPULATION_LAYERS = [
  'soldiers',
  'children',
  'adults',
] as const satisfies readonly components.HistoryTotal[];
export const HOUSED_LINE: components.HistoryTotal = 'housedPeople';

/** The grown people without a home, as the residents window's "no home" filter lists them: soldiers and
 *  heroes live in none. */
export function homeless(people: readonly SeatPerson[]): number[] {
  return people
    .filter(
      (person) =>
        (person.kind === 'woman' || person.kind === 'worker' || person.kind === 'civilian') && !person.housed,
    )
    .map((person) => person.id);
}
