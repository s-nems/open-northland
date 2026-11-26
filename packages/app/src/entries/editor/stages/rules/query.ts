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
  /** Off at the start, and no other rule the game plays switches it on; read only while its filter
   *  is on. */
  readonly unused: () => boolean;
  /** A line of it names the thing of „Które używają”. */
  readonly uses: boolean;
  /** Its name, sentence, goal text and script names as {@link foldPhrase} folds them; read only while
   *  the search has a phrase. */
  readonly text: () => string;
}

/** The search field read: `#41` alone is that rule and no other, a bare number is also a phrase. */
export interface SearchQuery {
  readonly number: number | null;
  readonly only: boolean;
  /** The query as {@link foldPhrase} folds it; empty for none. */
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
export function parseSearch(query: string): SearchQuery {
  const trimmed = query.trim();
  const only = RULE_NUMBER.exec(trimmed);
  if (only !== null) return { number: Number(only[1]), only: true, phrase: '' };
  const number = BARE_NUMBER.test(trimmed) ? Number(trimmed) : null;
  return { number, only: false, phrase: foldPhrase(trimmed) };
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
