import type { Rule } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  type ListQuery,
  matchesQuery,
  parseSearch,
  type RuleFacts,
  type RuleFilter,
} from '../../../../../src/entries/editor/stages/rules/query.js';

function facts(number: number, fields: Partial<Rule> = {}, more: Partial<RuleFacts> = {}): RuleFacts {
  return {
    rule: {
      id: `r${number}`,
      active: true,
      visible: false,
      require: 'all',
      conditions: [],
      actions: [],
      ...fields,
    },
    number,
    warnings: 0,
    unused: () => false,
    uses: false,
    text: () => `fala ${number}\nwyslij grupe fala do punktu plaza 41`,
    ...more,
  };
}

const query = (search: string, filters: readonly RuleFilter[] = [], uses: ListQuery['uses'] = null) => ({
  search: parseSearch(search),
  filters: new Set(filters),
  uses,
});

describe('the rule list query', () => {
  it('finds a rule by every word of the search, without diacritics or case', () => {
    expect(matchesQuery(query('Wyślij PLAŻA'), facts(3))).toBe(true);
    expect(matchesQuery(query('wyślij smok'), facts(3))).toBe(false);
  });

  it('takes #41 alone as that rule and a bare number as a number or a word', () => {
    expect(parseSearch('  #41 ')).toEqual({ number: 41, only: true, words: [] });
    expect(matchesQuery(query('#41'), facts(41))).toBe(true);
    // The rule's text holds „41” too, but „#41” is the rule numbered 41 and no other.
    expect(matchesQuery(query('#41'), facts(3))).toBe(false);
    expect(matchesQuery(query('41'), facts(3))).toBe(true);
    expect(matchesQuery(query('7'), facts(7, {}, { text: () => '' }))).toBe(true);
  });

  it('keeps a rule only when every toggled filter holds', () => {
    const offAndUnused = facts(2, { active: false }, { unused: () => true });
    expect(matchesQuery(query('', ['off', 'unused']), offAndUnused)).toBe(true);
    expect(matchesQuery(query('', ['off', 'unused']), facts(2, { active: false }))).toBe(false);
    expect(matchesQuery(query('', ['skipped']), facts(2, { skip: true }))).toBe(true);
    expect(matchesQuery(query('', ['repeat']), facts(2))).toBe(false);
    expect(matchesQuery(query('', ['goal']), facts(2, { visible: true }))).toBe(true);
    expect(matchesQuery(query('', ['warnings']), facts(2, {}, { warnings: 1 }))).toBe(true);
  });

  it('with „Które używają” keeps only the rules whose lines name the thing', () => {
    expect(matchesQuery(query('', [], 'a1'), facts(2, {}, { uses: true }))).toBe(true);
    expect(matchesQuery(query('', [], 'a1'), facts(2))).toBe(false);
  });
});
