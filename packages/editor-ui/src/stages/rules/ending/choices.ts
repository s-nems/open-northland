import type { EditorDocument } from '@open-northland/editor/model';
import {
  type Ending,
  type EndingReading,
  type EndingSetting,
  type MainBuilding,
  writesRules,
} from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../i18n/index.js';
import type { ContentChoice } from '../../../reading/choices.js';
import type { AmountRow } from '../recipes/fields/amounts.js';

/** Editor design values, which the map does not store until a choice
 *  writes them: a goods or people ending counts to 200, a time limit falls at 60:00. */
export const DEFAULT_AMOUNT = 200;
const SECONDS_PER_MINUTE = 60;
const DEFAULT_LIMIT_MINUTES = 60;
/** A goods ending counts one good at least: with none the game would declare a winner at once. */
export const LEAST_GOODS = 1;

/** The entries of the select: „Mieszkańcy” holds both counts of people, which its detail tells apart. */
const ENTRIES = ['eliminate', 'goods', 'people', 'timeLimit', 'mainBuilding', 'ownRules'] as const;
export type EndingEntry = (typeof ENTRIES)[number];
export const entryNamed = (id: string): EndingEntry | undefined => ENTRIES.find((entry) => entry === id);
/** The entries each kind of map offers: a skirmish names nobody a time
 *  limit could make the winner. */
export const OFFERED: Readonly<Record<EditorDocument['kind'], readonly EndingEntry[]>> = {
  skirmish: ['eliminate', 'goods', 'people', 'mainBuilding', 'ownRules'],
  scenario: ['eliminate', 'goods', 'people', 'timeLimit', 'mainBuilding', 'ownRules'],
};

/** The numbers the detail's fields hold, kept for the session per map so a choice taken again finds
 *  them. */
export interface EndingDraft {
  amount: number;
  /** The goods a goods ending counts, all of which the winner gathers. */
  goods: AmountRow[];
  people: 'inhabitants' | 'soldiers';
  seconds: number;
  outcome: 'won' | 'lost';
  /** The main building of each seat that has one; a seat left out has none. */
  buildings: MainBuilding[];
}

/** The draft before the map holds any numbers, counting the first of `goods`. */
export function freshDraft(goods: readonly ContentChoice[]): EndingDraft {
  return {
    amount: DEFAULT_AMOUNT,
    goods: goods.slice(0, LEAST_GOODS).map((choice) => ({ slug: choice.slug, amount: DEFAULT_AMOUNT })),
    people: 'inhabitants',
    seconds: DEFAULT_LIMIT_MINUTES * SECONDS_PER_MINUTE,
    outcome: 'won',
    buildings: [],
  };
}

/** The name of `choice` on a map of `kind`: the eliminate ending is „Ostatni na mapie” on a skirmish,
 *  whose game sees it out, and „Pokonanie rywali” on a scenario, whose rule does. */
export function endingName(
  names: EditorMessages['players']['ending']['choices'],
  choice: Ending,
  kind: EditorDocument['kind'],
): string {
  if (choice === 'eliminate') return kind === 'scenario' ? names.eliminateScenario : names.eliminate;
  return names[choice];
}

export const entryOf = (choice: Ending): EndingEntry =>
  choice === 'inhabitants' || choice === 'soldiers' ? 'people' : choice;

/** The setting `entry` writes with the numbers of `draft`. */
export function settingOf(entry: EndingEntry, draft: EndingDraft): EndingSetting {
  switch (entry) {
    case 'eliminate':
    case 'ownRules':
      return { choice: entry };
    case 'goods':
      return { choice: 'goods', goods: draft.goods.map(({ slug, amount }) => ({ good: slug, amount })) };
    case 'people':
      return { choice: draft.people, amount: draft.amount };
    case 'timeLimit':
      return { choice: 'timeLimit', seconds: draft.seconds, outcome: draft.outcome };
    case 'mainBuilding':
      return { choice: 'mainBuilding', buildings: draft.buildings };
  }
}

/** `draft` with the numbers `setting` holds. */
export function heldIn(draft: EndingDraft, setting: EndingSetting | null): void {
  switch (setting?.choice) {
    case 'goods':
      draft.goods = setting.goods.map(({ good, amount }) => ({ slug: good, amount }));
      return;
    case 'inhabitants':
    case 'soldiers':
      draft.people = setting.choice;
      draft.amount = setting.amount;
      return;
    case 'timeLimit':
      draft.seconds = setting.seconds;
      draft.outcome = setting.outcome;
      return;
    case 'mainBuilding':
      draft.buildings = [...setting.buildings];
      return;
    default:
      return;
  }
}

/** Whether the choice writes rules the map lacks while its players are there: an automatic write the
 *  author took back, which the detail offers again. */
export function unwritten(kind: EditorDocument['kind'], reading: EndingReading): boolean {
  return writesRules(kind, reading.choice) && !reading.waiting && reading.written === 'none';
}
