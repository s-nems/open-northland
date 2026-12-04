import type { MapScopeModel } from '@open-northland/editor/model';
import { hasEmptyField, outOfPlay, type Referent, type ScriptIndex } from '@open-northland/editor/rules';
import type { Rule, RuleId } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { foldPhrase, phraseAt } from '../../../controls/search-words.js';
import { shownLabel } from '../../../reading/names.js';
import type { RuleReading } from '../../../reading/reading.js';
import {
  type ListQuery,
  matchesQuery,
  parseSearch,
  type RuleFacts,
  type RuleFilter,
  type SearchQuery,
  searchedSeat,
} from './query.js';
import type { UseCandidate } from './use-candidates.js';

export interface RuleMatchingDeps {
  readonly words: EditorMessages['rules']['list'];
  readonly scope: MapScopeModel;
  readonly index: ScriptIndex;
  readonly reading: RuleReading;
  readonly warnings: (id: RuleId) => number;
}

/** Which rules the list's query shows. */
export interface RuleMatching {
  query(search: string, filters: ReadonlySet<RuleFilter>, uses: UseCandidate | null): ListQuery;
  shown(current: ListQuery): ReadonlySet<RuleId>;
  /** The rules whose name holds the search's phrase, or whose number it is. */
  named(search: SearchQuery): ReadonlySet<RuleId>;
  /** What a row marks of the search: the phrase, or for a seat its running text, as its lines name it. */
  marked(search: SearchQuery): string;
}

export function createRuleMatching(deps: RuleMatchingDeps): RuleMatching {
  const { scope, index, reading } = deps;
  const seats = createSeatSearch(deps);

  function factsOf(
    rule: Rule,
    run: number,
    users: ReadonlySet<RuleId> | null,
    seatUsers: ReadonlySet<RuleId> | null,
  ): RuleFacts {
    return {
      rule,
      number: run + 1,
      namesSeat: () => seatUsers?.has(rule.id) === true,
      warnings: deps.warnings(rule.id),
      unfilled: () => hasEmptyField(rule),
      unused: () => outOfPlay(index, rule),
      uses: users?.has(rule.id) === true,
      text: () => reading.search(rule),
    };
  }
  /** The rules whose lines name `referent`. */
  function lineUsers(referent: Referent): ReadonlySet<RuleId> {
    return new Set(index.usesOf(referent).flatMap((use) => (use.where === 'line' ? [use.rule] : [])));
  }

  return {
    query: (search, filters, uses) => ({
      search: parseSearch(search, seats.of),
      filters,
      uses: uses?.referent ?? null,
    }),
    shown(current) {
      const users = current.uses === null ? null : lineUsers(current.uses);
      const { seat } = current.search;
      const seatUsers = seat === null ? null : lineUsers(seat);
      return new Set(
        scope.script.folders
          .flatMap((folder) => folder.rules)
          .filter((rule, run) => matchesQuery(current, factsOf(rule, run, users, seatUsers)))
          .map((rule) => rule.id),
      );
    },
    named({ number, phrase }) {
      return new Set(
        scope.script.folders
          .flatMap((folder) => folder.rules)
          .filter(
            (rule, run) =>
              run + 1 === number ||
              (phrase !== '' && phraseAt(foldPhrase(shownLabel(rule.label) ?? ''), phrase) >= 0),
          )
          .map((rule) => rule.id),
      );
    },
    marked: ({ phrase, seat }) => (seat === null ? phrase : seats.tail(seat)),
  };
}

/** The seats as the search knows them: the forms of the seat word, and each seat's running text from
 *  its number on, read again when the seats or their names change. */
function createSeatSearch({ words, scope, reading }: RuleMatchingDeps) {
  const forms = words.seatWords
    .split(',')
    .map((form) => foldPhrase(form).trim())
    .filter((form) => form !== '');
  let readFrom: readonly unknown[] = [];
  let tails: ReadonlyMap<number, string> = new Map();
  const read = (): ReadonlyMap<number, string> => {
    const { seats: entries } = scope.script;
    if (readFrom[0] === entries && readFrom[1] === scope.texts) return tails;
    readFrom = [entries, scope.texts];
    tails = new Map(
      entries.flatMap(({ seat }): [number, string][] => {
        const text = foldPhrase(reading.names.seatText(seat));
        const at = text.indexOf(String(seat));
        return at < 0 ? [] : [[seat, text.slice(at)]];
      }),
    );
    return tails;
  };
  return {
    of: (phrase: string) => searchedSeat(phrase, forms, read()),
    tail: (seat: number) => read().get(seat) ?? '',
  };
}
