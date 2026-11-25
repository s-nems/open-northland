import {
  type CountForms,
  catalogueSearch,
  type RuleVocabulary,
  searchCatalogue,
  vocabularyProblems,
} from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { CHECK_SECONDS, testNames } from '../../../../editor/test/support/rule-vocabulary.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { LOCALE_CODES } from '../../../src/i18n/index.js';

/** The names of a small map; a blank entry names nothing of it. */
const MAP_NAMES = testNames();

describe('rule vocabulary', () => {
  it.each(LOCALE_CODES)(
    'gives %s a template for every goal and result, showing what English shows',
    async (locale) => {
      const english = await loadEditorMessages('eng');
      const own = await loadEditorMessages(locale);
      expect(vocabularyProblems(own.rules.vocabulary, english.rules.vocabulary)).toEqual([]);
    },
  );
});

describe("the picker's search words", () => {
  /** The first entries the picker lists for `query` in Polish and English, by script name. */
  async function searching() {
    const polish = await loadEditorMessages('pol');
    const english = await loadEditorMessages('eng');
    const context = (vocabulary: RuleVocabulary) => ({
      vocabulary,
      names: MAP_NAMES,
      plural: (_count: number, forms: CountForms) => forms.many,
      checkSeconds: CHECK_SECONDS,
    });
    const search = catalogueSearch([context(polish.rules.vocabulary), context(english.rules.vocabulary)]);
    return (table: 'goals' | 'results', query: string) =>
      searchCatalogue(search, table, query).map((entry) => entry.op);
  }

  it('finds the conditions an author names in plain words, a keyword ahead of the rest', async () => {
    const found = await searching();
    expect(found('goals', 'gracz ginie')[0]).toBe('PlayerDied');
    expect(found('goals', 'umiera')[0]).toBe('HumansDied');
    expect(found('goals', 'przegral')[0]).toBe('PlayerDied');
    expect(found('goals', 'player dies')[0]).toBe('PlayerDied');
    for (const query of ['po 10 minutach', 'po czasie', 'uplynelo'])
      expect(found('goals', query)[0]).toBe('TimeGone');
  });

  it('finds the actions an author names in plain words, a keyword ahead of the rest', async () => {
    const found = await searching();
    for (const query of ['daj towary', 'drewno', 'surowce'])
      expect(found('results', query)[0]).toBe('AddGoodsToAnyStock');
    expect(found('results', 'koniec gry').slice(0, 2)).toEqual(['MissionWon', 'MissionFailed']);
    expect(found('results', 'wróg')[0]).toBe('SetDiplomacy');
  });
});
