import type { Seat } from '@open-northland/data';
import type { PlanCard } from '@open-northland/editor/rules';
import type { ConditionRef } from '@open-northland/map-format';
import { foldPhrase, phraseAt } from '../../../../controls/search-words.js';
import { type PlanCardSource, tasksText } from './card.js';
import { rowKey } from './links.js';

/** A seat's plan card, one of its rows by `ref`, or one of its tasks by its place `task` in the plan's
 *  list, under the row `ref` names or, for null, under the standing tasks. */
export interface PlanSpot {
  readonly seat: Seat;
  readonly ref: ConditionRef | null;
  readonly task: number | null;
}

/** A task line as the dimmed, found and open lines are keyed by. */
export const taskKey = (seat: Seat, task: number): string => `${seat} task ${task}`;

/** The key of a spot: a task's `taskKey`, a row's `rowKey`, a card's its seat. */
export const spotKey = (spot: PlanSpot): string =>
  spot.task !== null
    ? taskKey(spot.seat, spot.task)
    : spot.ref === null
      ? String(spot.seat)
      : rowKey(spot.seat, spot.ref);

/** A task's words, folded, and its place in the plan's list. */
interface TaskWords {
  readonly at: number;
  readonly text: string;
}

/** The words a search reads on a card, folded: its seat and standing tasks, each standing task, and per
 *  row its tasks and what its condition tests, then each of its tasks. */
interface CardWords {
  readonly seat: Seat;
  readonly own: string;
  readonly standing: readonly TaskWords[];
  readonly rows: readonly {
    readonly ref: ConditionRef;
    readonly text: string;
    readonly tasks: readonly TaskWords[];
  }[];
}

const read = new WeakMap<readonly PlanCard[], readonly CardWords[]>();

function wordsOf(source: PlanCardSource, cards: readonly PlanCard[]): readonly CardWords[] {
  const known = read.get(cards);
  if (known !== undefined) return known;
  const made = cards.map((card) => {
    const tasks = (places: readonly number[]): readonly TaskWords[] =>
      places.map((at) => ({ at, text: foldPhrase(source.task(card.seat, at).line) }));
    // A line break parts two fields, so no phrase spans them.
    return {
      seat: card.seat,
      own: foldPhrase(`${source.seatText(card.seat)}\n${tasksText(source, card.standing)}`),
      standing: tasks(card.standingAt),
      rows: card.rows.map((row) => ({
        ref: row.ref,
        text: foldPhrase(`${tasksText(source, row.tasks)}\n${source.condition(card.seat, row)}`),
        tasks: tasks(row.taskAt),
      })),
    };
  });
  read.set(cards, made);
  return made;
}

/** What a search found among the plan cards. */
export interface PlanFinds {
  /** In band order: a card its seat or standing tasks hold the search on, else its standing tasks
   *  found; then per row the row, else its tasks found. */
  readonly spots: readonly PlanSpot[];
  /** The key of each card with a find and of each row and task found; a card or row found itself finds
   *  everything under it, and a task found keeps its row. */
  readonly keys: ReadonlySet<string>;
}

/** The cards, rows and tasks of `cards` whose words hold `search`, as a phrase; the words are read once
 *  per array of cards, so a search over a big script reads its plans once. */
export function findPlans(source: PlanCardSource, cards: readonly PlanCard[], search: string): PlanFinds {
  const phrase = foldPhrase(search.trim());
  const spots: PlanSpot[] = [];
  const keys = new Set<string>();
  const holds = (text: string): boolean => phraseAt(text, phrase) >= 0;
  for (const card of wordsOf(source, cards)) {
    const { seat } = card;
    const before = spots.length;
    /** The tasks of one heading found, `whole` for a heading found itself. */
    const findTasks = (tasks: readonly TaskWords[], ref: ConditionRef | null, whole: boolean): boolean => {
      let any = false;
      for (const { at, text } of tasks) {
        if (!whole && !holds(text)) continue;
        if (!whole) spots.push({ seat, ref, task: at });
        keys.add(taskKey(seat, at));
        any = true;
      }
      return any;
    };
    const whole = holds(card.own);
    if (whole) spots.push({ seat, ref: null, task: null });
    findTasks(card.standing, null, whole);
    for (const row of card.rows) {
      const found = whole || holds(row.text);
      if (found && !whole) spots.push({ seat, ref: row.ref, task: null });
      if (findTasks(row.tasks, row.ref, found) || found) keys.add(rowKey(seat, row.ref));
    }
    if (spots.length > before) keys.add(String(seat));
  }
  return { spots, keys };
}
