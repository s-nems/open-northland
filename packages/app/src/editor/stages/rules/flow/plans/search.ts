import type { Seat } from '@open-northland/data';
import type { PlanCard } from '@open-northland/editor/rules';
import type { ConditionRef } from '@open-northland/map-format';
import { foldPhrase, phraseAt } from '../../../../controls/search-words.js';
import { type PlanCardSource, tasksText } from './card.js';
import { rowKey } from './links.js';

/** A seat's plan card, or one of its rows by `ref`. */
export interface PlanSpot {
  readonly seat: Seat;
  readonly ref: ConditionRef | null;
}

/** The key of a spot: a row's `rowKey`, a card's its seat. */
export const spotKey = (spot: PlanSpot): string =>
  spot.ref === null ? String(spot.seat) : rowKey(spot.seat, spot.ref);

/** The words a search reads on a card, folded: its seat and standing tasks, and per row its tasks and
 *  what its condition tests. */
interface CardWords {
  readonly seat: Seat;
  readonly own: string;
  readonly rows: readonly { readonly ref: ConditionRef; readonly text: string }[];
}

const read = new WeakMap<readonly PlanCard[], readonly CardWords[]>();

function wordsOf(source: PlanCardSource, cards: readonly PlanCard[]): readonly CardWords[] {
  const known = read.get(cards);
  if (known !== undefined) return known;
  // A line break parts two fields, so no phrase spans them.
  const made = cards.map((card) => ({
    seat: card.seat,
    own: foldPhrase(`${source.seatText(card.seat)}\n${tasksText(source, card.standing)}`),
    rows: card.rows.map((row) => ({
      ref: row.ref,
      text: foldPhrase(`${tasksText(source, row.tasks)}\n${source.condition(card.seat, row)}`),
    })),
  }));
  read.set(cards, made);
  return made;
}

/** What a search found among the plan cards. */
export interface PlanFinds {
  /** In band order: a card its seat or standing tasks hold the search on, then its rows found. */
  readonly spots: readonly PlanSpot[];
  /** The key of each card with a find and of each row found; a card found itself finds every row. */
  readonly keys: ReadonlySet<string>;
}

/** The cards and rows of `cards` whose words hold `search`, as a phrase; the words are read once per
 *  array of cards, so a search over a big script reads its plans once. */
export function findPlans(source: PlanCardSource, cards: readonly PlanCard[], search: string): PlanFinds {
  const phrase = foldPhrase(search.trim());
  const spots: PlanSpot[] = [];
  const keys = new Set<string>();
  for (const card of wordsOf(source, cards)) {
    const whole = phraseAt(card.own, phrase) >= 0;
    if (whole) spots.push({ seat: card.seat, ref: null });
    for (const row of card.rows) {
      if (!whole && phraseAt(row.text, phrase) < 0) continue;
      if (!whole) spots.push({ seat: card.seat, ref: row.ref });
      keys.add(rowKey(card.seat, row.ref));
    }
    if (whole || spots.at(-1)?.seat === card.seat) keys.add(String(card.seat));
  }
  return { spots, keys };
}
