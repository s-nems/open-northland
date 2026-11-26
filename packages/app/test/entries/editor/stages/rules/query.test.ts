import type { Rule } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  type ListQuery,
  matchesQuery,
  parseSearch,
  phraseIn,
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
    text: () => `fala ${number}\ngracz 30 wyslij grupe fala do punktu plaza 41`,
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

  it('finds the phrase in the text as written, its diacritics and doubled spaces kept', () => {
    const text = 'Gracz 3  dostaje: Żółw';
    const found = phraseIn(text, parseSearch('3 dostaje: zolw').phrase);
    expect(found === null ? null : text.slice(found.start, found.end)).toBe('3  dostaje: Żółw');
    expect(phraseIn(text, parseSearch('13').phrase)).toBeNull();
  });

  it('takes #41 alone as that rule and a bare number as a number or a phrase', () => {
    expect(parseSearch('  #41 ')).toEqual({ number: 41, only: true, phrase: '' });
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
    const defeat = facts(2, { actions: [{ op: 'MissionFailed', player: 0 }] });
    expect([
      matchesQuery(query('', ['ending']), defeat),
      matchesQuery(query('', ['ending']), facts(2)),
    ]).toEqual([true, false]);
  });

  it('with „Które używają” keeps only the rules whose lines name the thing', () => {
    expect(matchesQuery(query('', [], 'a1'), facts(2, {}, { uses: true }))).toBe(true);
    expect(matchesQuery(query('', [], 'a1'), facts(2))).toBe(false);
  });
});
