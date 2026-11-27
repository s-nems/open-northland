import type { Rule } from '@open-northland/data/map-format';
import type { Referent } from '@open-northland/editor/rules';
import { foldPhrase, phraseAt } from '../../../../hud/dom/parts/name-search.js';

/** The toggles of „Filtry” (UI.md "Rule list"), in the popover's order. */
export const RULE_FILTERS = [
  'on',
  'off',
  'repeat',
  'goal',
  'ending',
  'warnings',
  'unfilled',
  'skipped',
  'unused',
] as const;
export type RuleFilter = (typeof RULE_FILTERS)[number];

/** The action that declares a player won, and the one that declares a player lost. */
const VERDICTS = { won: 'MissionWon', lost: 'MissionFailed' } as const;
type Verdict = keyof typeof VERDICTS;

/** Whether `rule` declares a player won or lost, or only `verdict`: a rule that ends the game for a
 *  player. */
export function declaresVerdict(rule: Rule, verdict?: Verdict): boolean {
  const ops: readonly string[] = verdict === undefined ? Object.values(VERDICTS) : [VERDICTS[verdict]];
  return rule.actions.some((line) => ops.includes(line.op));
}

/** What the search and the filters read of a rule. */
export interface RuleFacts {
  readonly rule: Rule;
  /** The number the author sees: the run index plus one. */
  readonly number: number;
  /** Its warnings in the map's problems. */
  readonly warnings: number;
  /** A line of it holds a field left empty; read only while its filter is on. */
  readonly unfilled: () => boolean;
  /** Off at the start, and no other rule the game plays switches it on; read only while its filter
   *  is on. */
  readonly unused: () => boolean;
  /** A line of it names the thing of „Które używają”. */
  readonly uses: boolean;
  /** Its name, sentence, goal text and script names as {@link foldPhrase} folds them; read only while
   *  the search has a phrase. */
  readonly text: () => string;
  /** A line of it names seat `seat`; read only while the search names a seat. */
  readonly namesSeat: (seat: number) => boolean;
}

/** The search field read: `#41` alone is that rule and no other, a bare number is also a phrase, and
 *  a phrase that names a seat is that seat. */
export interface SearchQuery {
  readonly number: number | null;
  readonly only: boolean;
  /** The query as {@link foldPhrase} folds it; empty for none. */
  readonly phrase: string;
  /** The seat the phrase names ({@link searchedSeat}), null for none. */
  readonly seat: number | null;
}

/** The search, the toggled filters and the thing whose users the list shows. */
export interface ListQuery {
  readonly search: SearchQuery;
  readonly filters: ReadonlySet<RuleFilter>;
  readonly uses: Referent | null;
}

const RULE_NUMBER = /^#(\d+)$/;
const BARE_NUMBER = /^\d+$/;
/** `query` read, `seatOf` telling the seat a folded phrase names. */
export function parseSearch(
  query: string,
  seatOf: (phrase: string) => number | null = () => null,
): SearchQuery {
  const trimmed = query.trim();
  const only = RULE_NUMBER.exec(trimmed);
  if (only !== null) return { number: Number(only[1]), only: true, phrase: '', seat: null };
  const number = BARE_NUMBER.test(trimmed) ? Number(trimmed) : null;
  const phrase = foldPhrase(trimmed);
  return { number, only: false, phrase, seat: phrase === '' ? null : seatOf(phrase) };
}

const LEADING_NUMBER = /^(\d+)(.*)$/su;

/**
 * The seat a folded search phrase names, so every form of its name finds the same rules: a seat word
 * of the language in one of its folded `forms` and a seat's number („gracza 3”), or a seat's number
 * and the start of what follows it in running text („3 (cy”). `tails` holds each seat's running text
 * from its number on, folded. A bare number names no seat: it stays a phrase of every text.
 */
export function searchedSeat(
  phrase: string,
  forms: readonly string[],
  tails: ReadonlyMap<number, string>,
): number | null {
  for (const form of ['', ...forms]) {
    if (!phrase.startsWith(form)) continue;
    const rest = phrase.slice(form.length).trimStart();
    const found = LEADING_NUMBER.exec(rest);
    const seat = found === null ? undefined : Number(found[1]);
    const tail = seat === undefined ? undefined : tails.get(seat);
    if (seat === undefined || tail === undefined || (form === '' && found?.[2] === '')) continue;
    if (tail.startsWith(rest)) return seat;
  }
  return null;
}

/** Whether the list shows less than every rule. */
export function isFiltering({ search, filters, uses }: ListQuery): boolean {
  return search.only || search.phrase !== '' || filters.size > 0 || uses !== null;
}

function filterHolds(filter: RuleFilter, facts: RuleFacts): boolean {
  const { rule } = facts;
  switch (filter) {
    case 'on':
      return rule.active;
    case 'off':
      return !rule.active;
    case 'repeat':
      return rule.repeat === true;
    case 'goal':
      return rule.visible;
    case 'ending':
      return declaresVerdict(rule);
    case 'warnings':
      return facts.warnings > 0;
    case 'unfilled':
      return facts.unfilled();
    case 'skipped':
      return rule.skip === true;
    case 'unused':
      return facts.unused();
  }
}

function searchHolds({ number, only, phrase, seat }: SearchQuery, facts: RuleFacts): boolean {
  if (only) return facts.number === number;
  // A seat is found by the lines that name it, not by the words that happen to name it.
  if (seat !== null) return facts.namesSeat(seat);
  if (phrase === '' || facts.number === number) return true;
  return phraseAt(facts.text(), phrase) >= 0;
}

/** Whether the rule passes the search, every toggled filter and „Które używają”. */
export function matchesQuery(query: ListQuery, facts: RuleFacts): boolean {
  if (query.uses !== null && !facts.uses) return false;
  for (const filter of query.filters) if (!filterHolds(filter, facts)) return false;
  return searchHolds(query.search, facts);
}
