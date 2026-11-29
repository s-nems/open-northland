import { describe, expect, it } from 'vitest';
import { catalogueSearch, searchCatalogue } from '../../src/rules/search.js';
import type { RuleVocabulary } from '../../src/rules/sentences/vocabulary.js';
import { testContext, testVocabulary } from '../support/rule-vocabulary.js';

const words = testVocabulary();
const polish: RuleVocabulary = {
  ...words,
  results: {
    ...words.results,
    // The people entry reads the one person's line it writes.
    SetHuman:
      'gracz {player} dostaje: {amount} × {job} w punkcie {point}[, plemię: {tribe}][, grupa: {people}][, zachowanie: {behaviour}]',
  },
  categories: { ...words.categories, places: 'Miejsca i ruch' },
  search: {
    kindWords: 'warunek skutek',
    goals: { TimeGone: 'minut odliczanie', PlayerDied: 'ёлка' },
    results: { SetHumanX: 'wojownik żołnierz', MoveHuman: '传送士兵', AddGoodsToAnyStock: 'zachowanie' },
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

  it('puts the entry named exactly by the query before the entries whose names contain it', () => {
    expect(found('results', 'SetMapAreaMarker')).toEqual(['SetMapAreaMarker', 'SetMapAreaMarkerMagic']);
    expect(found('goals', 'findhumans').slice(0, 2)).toEqual(['FindHumans', 'FindHumansByHumans']);
  });

  it('ignores digits, case and diacritics, and finds nothing by the kind words alone', () => {
    expect(found('goals', 'co 10 MINUT')).toEqual(['TimeGone']);
    expect(found('results', 'ZOLNIERZ')).toEqual(['SetHumanX']);
    expect(found('results', 'plemie')).toContain('SetHumanX');
    expect(found('goals', 'ЕЛКА')).toEqual(['PlayerDied']);
    expect(found('results', '传送')).toEqual(['MoveHuman']);
    expect(found('goals', 'warunek')).toEqual([]);
    expect(found('goals', '600')).toEqual([]);
  });

  it('lists the common entries first and leaves out what the picker does not offer', () => {
    expect(found('results', 'spawn').slice(0, 2)).toEqual(['SetHumanX', 'SetAnimal']);
    expect(found('results', 'spawn')).not.toContain('SetHuman');
    expect(found('goals', 'construction')).not.toContain('IsLandscapePlayer10ConstructionSignOnPoint');
  });

  it('puts an entry whose keywords hold a word ahead of one whose text holds it', () => {
    // „zachowanie” is a keyword of one entry and a word of SetHumanX's sentence.
    expect(found('results', 'zachowanie').slice(0, 2)).toEqual(['AddGoodsToAnyStock', 'SetHumanX']);
  });

  it('finds a longer word by a keyword that is its stem, and a keyword by its beginning', () => {
    expect(found('goals', 'minutach')).toEqual(['TimeGone']);
    expect(found('results', 'żołn')).toEqual(['SetHumanX']);
  });

  it('offers the unlock shortcut by both original names', () => {
    expect(searchCatalogue(search, 'results', 'AllowHouse')).toContainEqual({
      table: 'shortcuts',
      op: 'unlockHouse',
    });
  });
});
