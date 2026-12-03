import { describe, expect, it } from 'vitest';
import { vocabularyProblems } from '../../../src/rules/sentences/check.js';
import type { RuleVocabulary } from '../../../src/rules/sentences/vocabulary.js';
import { testVocabulary } from '../../support/rule-vocabulary.js';

const reference = testVocabulary();

function problemsWith(change: (words: RuleVocabulary) => RuleVocabulary): readonly string[] {
  return vocabularyProblems(change(testVocabulary()), reference);
}

describe('vocabulary problems', () => {
  it('finds none in a vocabulary that shows every field the reference shows', () => {
    expect(vocabularyProblems(reference, reference)).toEqual([]);
  });

  it('names a template that drops, invents or misplaces a field', () => {
    expect(problemsWith((words) => ({ ...words, goals: { ...words.goals, seatDefeated: 'out' } }))).toEqual([
      'goals.seatDefeated: shows  where the reference shows seat',
      'goals.seatDefeated: never shows seat',
    ]);
    expect(
      problemsWith((words) => ({ ...words, goals: { ...words.goals, seatDefeated: '{seat} {team}' } })),
    ).toContain('goals.seatDefeated: names team');
    expect(
      problemsWith((words) => ({
        ...words,
        results: { ...words.results, spawnPeople: '{seat} {count} {job} {point} {tribe} {into} {behavior}' },
      })),
    ).toContain('results.spawnPeople: tribe is optional');
    expect(
      problemsWith((words) => ({
        ...words,
        results: { ...words.results, withdrawTribute: 'withdraw[ {tribute}]' },
      })),
    ).toContain('results.withdrawTribute: tribute is not optional');
  });

  it("refuses a flag or a part of a building's look in the text", () => {
    const shown = problemsWith((words) => ({
      ...words,
      results: {
        ...words.results,
        setRuleVisible: { on: '{rule} {visible}', off: '{rule}' },
        spawnBuilding: {
          on: '{seat} {houseType} {stage} {point}[ {buildings}]',
          off: '{seat} {houseType} {point}[ {buildings}]',
        },
      },
    }));
    expect(shown).toContain('results.setRuleVisible (on): shows visible');
    expect(shown).toContain('results.spawnBuilding (on): shows stage');
  });

  it('names a template that does not parse, and a rule frame naming other parts', () => {
    expect(
      problemsWith((words) => ({ ...words, goals: { ...words.goals, seatDefeated: '[{seat}' } }))[0],
    ).toMatch(/goals\.seatDefeated: a part left open/);
    expect(
      problemsWith((words) => ({ ...words, rule: { ...words.rule, all: 'When {conditions}: {actions}.' } })),
    ).toEqual(['rule.all: names actions conditions']);
  });

  it('names an optional part in the words around the lines, where nothing can hide it', () => {
    expect(
      problemsWith((words) => ({
        ...words,
        endings: { ...words.endings, repeatUnpaced: 'Repeat[ every {time}].' },
      })),
    ).toEqual(['endings.repeatUnpaced: has an optional part']);
  });

  it('names a template whose forms are not the readings and plural forms its row asks for', () => {
    // A catalogue built outside the type system can give a counted line one text.
    const single = '{seat} {count}' as unknown as RuleVocabulary['goals']['inhabitantCount'];
    expect(
      problemsWith((words) => ({ ...words, goals: { ...words.goals, inhabitantCount: single } })),
    ).toEqual(['goals.inhabitantCount: other forms than its row asks for']);
  });

  it('accepts the readings of an entry in any order', () => {
    const { on, off } = reference.results.setRuleVisible as { readonly on: string; readonly off: string };
    expect(
      problemsWith((words) => ({ ...words, results: { ...words.results, setRuleVisible: { off, on } } })),
    ).toEqual([]);
  });

  it('names a missing entry of a catalogue that does not type-check', () => {
    const { seatDefeated: _dropped, ...goals } = reference.goals;
    expect(problemsWith((words) => ({ ...words, goals: goals as RuleVocabulary['goals'] }))).toEqual([
      'goals.seatDefeated: missing',
    ]);
  });
});
