import { MISSION_GOALS, MISSION_RESULTS, RESULTS_NOT_RUN } from '@open-northland/data';
import { GOAL_KINDS, RESULT_KINDS } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { entryFacts } from '../../src/rules/catalogue.js';
import { catalogueSearch, searchCatalogue } from '../../src/rules/search.js';
import type { RuleVocabulary } from '../../src/rules/sentences/vocabulary.js';
import { testContext, testVocabulary } from '../support/rule-vocabulary.js';

const words = testVocabulary();
const polish: RuleVocabulary = {
  ...words,
  results: {
    ...words.results,
    spawnPeople:
      'gracz {seat} dostaje: {count} × {figure} w punkcie {point}[, grupa: {into}][, zachowanie: {behavior}]',
  },
  categories: { ...words.categories, places: 'Miejsca i ruch' },
  search: {
    kindWords: 'warunek skutek',
    goals: { timePassed: 'minut odliczanie', seatDefeated: 'ёлка' },
    results: { spawnPeople: 'wojownik żołnierz', teleportPeople: '传送士兵', addGoodsToStock: 'zachowanie' },
  },
};
const search = catalogueSearch([testContext(polish), testContext()]);
const found = (table: 'goals' | 'results', query: string) =>
  searchCatalogue(search, table, query).map((entry) => entry.kind);

describe('catalogue search', () => {
  it('finds spawnPeople by the script word a veteran knows', () => {
    expect(found('results', 'spawn')).toContain('spawnPeople');
  });

  it('finds an entry by its sentence, its category and its everyday words, in every language given', () => {
    expect(found('results', 'dostaje')).toEqual(['spawnPeople']);
    expect(found('results', 'wojownik')).toEqual(['spawnPeople']);
    expect(found('goals', 'odliczanie')).toEqual(['timePassed']);
    expect(found('results', 'beam')).toEqual(['teleportPeople']);
    expect(found('goals', 'miejsca ruch')).toContain('groupInArea');
  });

  it('puts the entry named exactly by the query before the entries whose names contain it', () => {
    expect(found('results', 'SetMapAreaMarker')).toEqual(['setAreaMarkers']);
    expect(found('goals', 'findhumans').slice(0, 2)).toEqual(['groupRevealed', 'groupNear']);
  });

  it('ignores digits, case and diacritics, and finds nothing by the kind words alone', () => {
    expect(found('goals', 'co 10 MINUT')).toEqual(['timePassed']);
    expect(found('results', 'ZOLNIERZ')).toEqual(['spawnPeople']);
    expect(found('goals', 'ЕЛКА')).toEqual(['seatDefeated']);
    expect(found('results', '传送')).toEqual(['teleportPeople']);
    expect(found('goals', 'warunek')).toEqual([]);
    expect(found('goals', '600')).toEqual([]);
  });

  it('lists the common entries first', () => {
    expect(found('results', 'spawn').slice(0, 2)).toEqual(['spawnPeople', 'spawnAnimal']);
  });

  it('puts an entry whose keywords hold a word ahead of one whose text holds it', () => {
    // „zachowanie” is a keyword of one entry and a word of spawnPeople's sentence.
    expect(found('results', 'zachowanie').slice(0, 2)).toEqual(['addGoodsToStock', 'spawnPeople']);
  });

  it("finds the map's own film before the campaign's ending film by the words of a film", () => {
    for (const query of ['film', 'video', 'movie']) {
      const kinds = found('results', query);
      expect(kinds.indexOf('playVideo'), query).toBeGreaterThanOrEqual(0);
      const ending = kinds.indexOf('endMapWithFilm');
      if (ending >= 0) expect(kinds.indexOf('playVideo'), query).toBeLessThan(ending);
    }
    expect(found('results', 'film')).toContain('endMapWithFilm');
  });

  it('finds a longer word by a keyword that is its stem, and a keyword by its beginning', () => {
    expect(found('goals', 'minutach')).toEqual(['timePassed']);
    expect(found('results', 'żołn')).toEqual(['spawnPeople']);
  });

  it("finds every kind the game runs by the name the original's script spells it by", () => {
    const notRun: readonly string[] = RESULTS_NOT_RUN;
    const missed = (
      table: 'goals' | 'results',
      rows: readonly (readonly [string, ...string[]])[],
      kindsOf: Readonly<Record<string, string | undefined>>,
    ) =>
      rows.flatMap(([original]) => {
        if (notRun.includes(original)) return [];
        const kind = kindsOf[original];
        if (kind === undefined) return [`${original}: no kind`];
        const kinds = searchCatalogue(search, table, original).flatMap((entry) => entryFacts(entry).kinds);
        return kinds.includes(kind) ? [] : [original];
      });
    expect(missed('goals', MISSION_GOALS, GOAL_KINDS)).toEqual([]);
    expect(missed('results', MISSION_RESULTS, RESULT_KINDS)).toEqual([]);
  });

  it('offers the unlock shortcut by both original names', () => {
    expect(searchCatalogue(search, 'results', 'AllowHouse')).toContainEqual({
      table: 'shortcuts',
      kind: 'unlockHouse',
    });
  });
});
