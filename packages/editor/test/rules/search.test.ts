import { describe, expect, it } from 'vitest';
import { catalogueSearch, searchCatalogue } from '../../src/rules/search.js';
import type { RuleVocabulary } from '../../src/rules/sentences/vocabulary.js';
import { testContext, testVocabulary } from '../support/rule-vocabulary.js';

const words = testVocabulary();
const polish: RuleVocabulary = {
  ...words,
  results: {
    ...words.results,
    SetHumanX:
      'gracz {player} dostaje: {amount} × {job} w punkcie {point}[, plemię: {tribe}][, grupa: {people}][, zachowanie: {behaviour}]',
  },
  categories: { ...words.categories, places: 'Miejsca i ruch' },
  search: {
    kindWords: 'warunek skutek',
    goals: { TimeGone: 'minut odliczanie' },
    results: { SetHumanX: 'wojownik żołnierz' },
  },
};
const search = catalogueSearch([testContext(polish), testContext()]);
const found = (table: 'goals' | 'results', query: string) =>
  searchCatalogue(search, table, query).map((entry) => entry.op);

describe('catalogue search', () => {
  it('finds SetHumanX by the script word a veteran knows', () => {
    expect(found('results', 'spawn')).toContain('SetHumanX');
  });

  it('finds an entry by its sentence, its category and its everyday words, in every language given', () => {
    expect(found('results', 'dostaje')).toEqual(['SetHumanX']);
    expect(found('results', 'wojownik')).toEqual(['SetHumanX']);
    expect(found('goals', 'odliczanie')).toEqual(['TimeGone']);
    expect(found('results', 'beam')).toEqual(['MoveHuman']);
    expect(found('goals', 'miejsca ruch')).toContain('FindPosByHumans');
  });

  it('puts the entry named exactly by the query first', () => {
    expect(found('results', 'SetHuman')[0]).toBe('SetHumanX');
    expect(found('results', 'sethumanx')[0]).toBe('SetHumanX');
    expect(found('results', 'ActivateMission')[0]).toBe('ActivateMission');
  });

  it('ignores digits, case and diacritics, and finds nothing by the kind words alone', () => {
    expect(found('goals', 'co 10 MINUT')).toEqual(['TimeGone']);
    expect(found('results', 'ZOLNIERZ')).toEqual(['SetHumanX']);
    expect(found('results', 'plemie')).toContain('SetHumanX');
    expect(found('goals', 'warunek')).toEqual([]);
    expect(found('goals', '600')).toEqual([]);
  });

  it('lists the common entries first and leaves out what the picker does not offer', () => {
    expect(found('results', 'spawn').slice(0, 2)).toEqual(['SetHumanX', 'SetAnimal']);
    expect(found('results', 'spawn')).not.toContain('SetHuman');
    expect(found('goals', 'construction')).not.toContain('IsLandscapePlayer10ConstructionSignOnPoint');
  });

  it('offers the unlock shortcut by both original names', () => {
    expect(searchCatalogue(search, 'results', 'AllowHouse')).toContainEqual({
      table: 'shortcuts',
      op: 'unlockHouse',
    });
  });
});
