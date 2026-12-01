import type { Rule } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  type ListQuery,
  matchesQuery,
  parseSearch,
  type RuleFacts,
  type RuleFilter,
  searchedSeat,
} from '../../../../../src/entries/editor/stages/rules/query.js';

/** A rule on at the start, or off with `off`. */
function facts(number: number, fields: Partial<Rule> | 'off' = {}, more: Partial<RuleFacts> = {}): RuleFacts {
  return {
    rule: {
      id: `r${number}`,
      ...(fields === 'off' ? {} : { active: true as const }),
      require: 'all',
      conditions: [],
      actions: [],
      ...(fields === 'off' ? {} : fields),
    },
    number,
    warnings: 0,
    unfilled: () => false,
    unused: () => false,
    uses: false,
    text: () => `fala ${number}\ngracz 30 wyslij grupe fala do punktu plaza 41`,
    namesSeat: (seat) => seat === number,
    ...more,
  };
}

const query = (search: string, filters: readonly RuleFilter[] = [], uses: ListQuery['uses'] = null) => ({
  search: parseSearch(search),
  filters: new Set(filters),
  uses,
});

describe('the rule list query', () => {
  it('finds a rule by the phrase of the search, without diacritics, case or doubled spaces', () => {
    expect(matchesQuery(query('Wyślij  GRUPĘ'), facts(3))).toBe(true);
    expect(matchesQuery(query('punktu plaża'), facts(3))).toBe(true);
    // Words apart or out of order are no phrase, and none spans two fields.
    expect(matchesQuery(query('wyślij plaża'), facts(3))).toBe(false);
    expect(matchesQuery(query('3 gracz'), facts(3))).toBe(false);
  });

  it('starts a number the phrase starts with at the start of a number', () => {
    expect(matchesQuery(query('30 wyślij'), facts(5))).toBe(true);
    expect(matchesQuery(query('0 wyślij'), facts(5))).toBe(false);
    // A number half typed at the end still finds.
    expect(matchesQuery(query('gracz 3'), facts(5))).toBe(true);
  });

  it('takes #41 alone as that rule and a bare number as a number or a phrase', () => {
    expect(parseSearch('  #41 ')).toEqual({ number: 41, only: true, phrase: '', seat: null });
    expect(matchesQuery(query('#41'), facts(41))).toBe(true);
    // The rule's text holds „41” too, but „#41” is the rule numbered 41 and no other.
    expect(matchesQuery(query('#41'), facts(3))).toBe(false);
    expect(matchesQuery(query('41'), facts(3))).toBe(true);
    expect(matchesQuery(query('7'), facts(7, {}, { text: () => '' }))).toBe(true);
  });

  it('keeps a rule only when every toggled filter holds', () => {
    const offAndUnused = facts(2, 'off', { unused: () => true });
    expect(matchesQuery(query('', ['off', 'unused']), offAndUnused)).toBe(true);
    expect(matchesQuery(query('', ['off', 'unused']), facts(2, 'off'))).toBe(false);
    expect(matchesQuery(query('', ['skipped']), facts(2, { skip: true }))).toBe(true);
    expect(matchesQuery(query('', ['repeat']), facts(2))).toBe(false);
    expect(matchesQuery(query('', ['goal']), facts(2, { visible: true }))).toBe(true);
    expect(matchesQuery(query('', ['warnings']), facts(2, {}, { warnings: 1 }))).toBe(true);
    expect(matchesQuery(query('', ['unfilled']), facts(2, {}, { unfilled: () => true }))).toBe(true);
    expect(matchesQuery(query('', ['unfilled']), facts(2))).toBe(false);
    const defeat = facts(2, { actions: [{ kind: 'loseMatch', seat: 0 }] });
    expect([
      matchesQuery(query('', ['ending']), defeat),
      matchesQuery(query('', ['ending']), facts(2)),
    ]).toEqual([true, false]);
  });

  it('with „Które używają” keeps only the rules whose lines name the thing', () => {
    expect(matchesQuery(query('', [], 'a1'), facts(2, {}, { uses: true }))).toBe(true);
    expect(matchesQuery(query('', [], 'a1'), facts(2))).toBe(false);
  });

  it('reads a seat word in any of its forms with a number, or a number with its name, as that seat', () => {
    const forms = ['gracz', 'gracza'];
    const tails = new Map([
      [3, '3 (cyjan)'],
      [30, '30 (czarny)'],
    ]);
    const seat = (phrase: string) => searchedSeat(phrase, forms, tails);
    expect(['gracz 3', 'gracza 3', '3 (cyjan)', '3 (cy', 'gracza 3 (cyj'].map(seat)).toEqual([3, 3, 3, 3, 3]);
    expect(['gracz 30', 'gracza 30 (cz'].map(seat)).toEqual([30, 30]);
    // A bare number stays a phrase of every text; a seat the map lacks or another name is no seat.
    expect(['3', 'gracz 4', '3 (czerwony)', 'graczowi', 'wyslij 3'].map(seat)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
    // The seat found, a rule is found by the lines that name it, not by its words.
    const search = parseSearch('gracza 3', seat);
    expect(search.seat).toBe(3);
    expect(matchesQuery({ search, filters: new Set(), uses: null }, facts(3))).toBe(true);
    expect(matchesQuery({ search, filters: new Set(), uses: null }, facts(30))).toBe(false);
  });
});
