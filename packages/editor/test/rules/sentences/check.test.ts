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
    expect(problemsWith((words) => ({ ...words, goals: { ...words.goals, PlayerDied: 'out' } }))).toEqual([
      'goals.PlayerDied: shows  where the reference shows player',
      'goals.PlayerDied: never shows player',
    ]);
    expect(
      problemsWith((words) => ({ ...words, goals: { ...words.goals, PlayerDied: '{player} {team}' } })),
    ).toContain('goals.PlayerDied: names team');
    expect(
      problemsWith((words) => ({
        ...words,
        results: { ...words.results, SetHuman: '{player} {job} {point} {tribe} {people} {behaviour}' },
      })),
    ).toContain('results.SetHuman: tribe is optional');
    expect(
      problemsWith((words) => ({
        ...words,
        results: { ...words.results, ClearTribute: 'withdraw[ {tribute}]' },
      })),
    ).toContain('results.ClearTribute: tribute is not optional');
  });

  it('refuses a flag or a level beside its building in the text', () => {
    const shown = problemsWith((words) => ({
      ...words,
      results: {
        ...words.results,
        SetVisible: { on: '{rule} {visible}', off: '{rule}' },
        SetHouse: {
          on: '{player} {house} {level} {point}[ {buildings}]',
          off: '{player} {house} {point}[ {buildings}]',
        },
      },
    }));
    expect(shown).toContain('results.SetVisible (on): shows visible');
    expect(shown).toContain('results.SetHouse (on): shows level');
  });

  it('names a template that does not parse, and a rule frame naming other parts', () => {
    expect(
      problemsWith((words) => ({ ...words, goals: { ...words.goals, PlayerDied: '[{player}' } }))[0],
    ).toMatch(/goals\.PlayerDied: a part left open/);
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
    const single = '{player} {amount}' as unknown as RuleVocabulary['goals']['Population'];
    expect(problemsWith((words) => ({ ...words, goals: { ...words.goals, Population: single } }))).toEqual([
      'goals.Population: other forms than its row asks for',
    ]);
  });

  it('accepts the readings of an entry in any order', () => {
    const { on, off } = reference.results.SetVisible as { readonly on: string; readonly off: string };
    expect(
      problemsWith((words) => ({ ...words, results: { ...words.results, SetVisible: { off, on } } })),
    ).toEqual([]);
  });

  it('names a missing entry of a catalogue that does not type-check', () => {
    const { PlayerDied: _dropped, ...goals } = reference.goals;
    expect(problemsWith((words) => ({ ...words, goals: goals as RuleVocabulary['goals'] }))).toEqual([
      'goals.PlayerDied: missing',
    ]);
  });
});
