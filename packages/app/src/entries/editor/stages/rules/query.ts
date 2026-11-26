import type { Rule } from '@open-northland/data/map-format';
import type { Referent } from '@open-northland/editor/rules';
import { foldText } from '../../../../hud/dom/parts/name-search.js';

/** The toggles of „Filtry” (UI.md "Rule list"), in the popover's order. */
export const RULE_FILTERS = [
  'on',
  'off',
  'repeat',
  'goal',
  'ending',
  'warnings',
  'skipped',
  'unused',
] as const;
export type RuleFilter = (typeof RULE_FILTERS)[number];

/** The actions that declare a player won or lost. */
const VERDICTS: ReadonlySet<string> = new Set(['MissionWon', 'MissionFailed']);

/** Whether `rule` declares a player won or lost: a rule that ends the game for a player. */
export function declaresVerdict(rule: Rule): boolean {
  return rule.actions.some((line) => VERDICTS.has(line.op));
}

/** What the search and the filters read of a rule. */
export interface RuleFacts {
  readonly rule: Rule;
  /** The number the author sees: the run index plus one. */
  readonly number: number;
  /** Its warnings in the map's problems. */
  readonly warnings: number;
  /** Off at the start, and no other rule the game plays switches it on; read only while its filter
   *  is on. */
  readonly unused: () => boolean;
  /** A line of it names the thing of „Które używają”. */
  readonly uses: boolean;
  /** Its name, sentence, goal text and script names as {@link searchText} folds them; read only while
   *  the search has a phrase. */
  readonly text: () => string;
}

/** The search field read: `#41` alone is that rule and no other, a bare number is also a phrase. */
export interface SearchQuery {
  readonly number: number | null;
  readonly only: boolean;
  /** The query as {@link searchText} folds it; empty for none. */
  readonly phrase: string;
}

/** The search, the toggled filters and the thing whose users the list shows. */
export interface ListQuery {
  readonly search: SearchQuery;
  readonly filters: ReadonlySet<RuleFilter>;
  readonly uses: Referent | null;
}

const RULE_NUMBER = /^#(\d+)$/;
const BARE_NUMBER = /^\d+$/;
/** A run of spaces within one field; a line break parts two fields. */
const SPACES = /[^\S\n]+/g;
const DIGIT = /\d/;

/** Text as the search compares it: folded as {@link foldText} folds it, each run of spaces one space.
 *  Join several fields with a line break, so no phrase spans two. */
export const searchText = (text: string): string => foldText(text).replace(SPACES, ' ');

/**
 * Where `phrase` first stands in `text` from `from` on, both as {@link searchText} folds them; a number
 * the phrase starts with starts a number of the text too, so „3” is in „gracz 3” and „gracz 30” but not
 * in „13”. -1 where it does not stand. The phrase's end is a prefix, so a half typed number still finds.
 */
export function phraseAt(text: string, phrase: string, from = 0): number {
  if (phrase === '') return from;
  const leadsWithDigit = DIGIT.test(phrase.charAt(0));
  for (let at = text.indexOf(phrase, from); at >= 0; at = text.indexOf(phrase, at + 1)) {
    if (leadsWithDigit && DIGIT.test(text.charAt(at - 1))) continue;
    return at;
  }
  return -1;
}

/** A space within one field, of which a run folds to one. */
const SPACE = /[^\S\n]/;

/**
 * Where `phrase`, as {@link searchText} folds it, first stands in `text`, in `text`'s own characters;
 * null where it does not.
 */
export function phraseIn(
  text: string,
  phrase: string,
): { readonly start: number; readonly end: number } | null {
  let folded = '';
  /** Per folded character, the original character's start and end. */
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  let spaced = false;
  for (const char of text) {
    const space = SPACE.test(char);
    const made = space ? (spaced ? '' : ' ') : foldText(char);
    spaced = space;
    for (let unit = 0; unit < made.length; unit++) {
      starts.push(at);
      ends.push(at + char.length);
    }
    folded += made;
    at += char.length;
  }
  const found = phraseAt(folded, phrase);
  if (found < 0 || phrase === '') return null;
  const start = starts[found];
  const end = ends[found + phrase.length - 1];
  return start === undefined || end === undefined ? null : { start, end };
}

export function parseSearch(query: string): SearchQuery {
  const trimmed = query.trim();
  const only = RULE_NUMBER.exec(trimmed);
  if (only !== null) return { number: Number(only[1]), only: true, phrase: '' };
  const number = BARE_NUMBER.test(trimmed) ? Number(trimmed) : null;
  return { number, only: false, phrase: searchText(trimmed) };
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
    case 'skipped':
      return rule.skip === true;
    case 'unused':
      return facts.unused();
  }
}

function searchHolds({ number, only, phrase }: SearchQuery, facts: RuleFacts): boolean {
  if (only) return facts.number === number;
  if (phrase === '' || facts.number === number) return true;
  return phraseAt(facts.text(), phrase) >= 0;
}

/** Whether the rule passes the search, every toggled filter and „Które używają”. */
export function matchesQuery(query: ListQuery, facts: RuleFacts): boolean {
  if (query.uses !== null && !facts.uses) return false;
  for (const filter of query.filters) if (!filterHolds(filter, facts)) return false;
  return searchHolds(query.search, facts);
}
