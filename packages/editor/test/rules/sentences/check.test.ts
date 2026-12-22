import { describe, expect, it } from 'vitest';
import { vocabularyProblems } from '../../../src/rules/sentences/check.js';
import type { RuleVocabulary } from '../../../src/rules/sentences/vocabulary.js';
import { testVocabulary } from '../../support/rule-vocabulary.js';

const reference = testVocabulary();

function problemsWith(change: (words: RuleVocabulary) => RuleVocabulary): readonly string[] {
  return vocabularyProblems(change(testVocabulary()), reference);
}

describe('vocabulary problems', () => {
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
        results: { ...words.results, spawnPeople: '{seat} {count} {figure} {point} {into} [{behavior}]' },
      })),
    ).toContain('results.spawnPeople: into is optional');
    expect(
      problemsWith((words) => ({
        ...words,
        results: { ...words.results, withdrawTribute: 'withdraw[ {tribute}]' },
      })),
    ).toContain('results.withdrawTribute: tribute is not optional');
  });
});
