import { MISSION_GOALS, MISSION_RESULTS } from '@open-northland/data';
import { GOAL_OPCODES, RESULT_OPCODES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { entryFacts, runsInGame } from '../../src/rules/catalogue.js';
import { catalogueSearch, searchCatalogue } from '../../src/rules/search.js';
import type { RuleVocabulary } from '../../src/rules/sentences/vocabulary.js';
import { testContext, testVocabulary } from '../support/rule-vocabulary.js';

const words = testVocabulary();
const polish: RuleVocabulary = {
  ...words,
  results: {
    ...words.results,
    // The people entry reads the one person's line it writes.
    spawnPerson:
      'gracz {seat} dostaje: {count} × {job} w punkcie {point}[, plemię: {tribe}][, grupa: {people}][, zachowanie: {behaviour}]',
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
  searchCatalogue(search, table, query).map((entry) => entry.op);

describe('catalogue search', () => {
  it('finds spawnPeople by the script word a veteran knows', () => {
    expect(found('results', 'spawn')).toContain('spawnPeople');
  });

  it('finds an entry by its sentence, its category and its everyday words, in every language given', () => {
    expect(found('results', 'dostaje')).toEqual(['spawnPeople']);
    expect(found('results', 'wojownik')).toEqual(['spawnPeople']);
    expect(found('goals', 'odliczanie')).toEqual(['timePassed']);
    expect(found('results', 'beam')).toEqual(['teleportPeople']);
    expect(found('goals', 'miejsca ruch')).toContain('peopleInArea');
  });

  it('puts the entry named exactly by the query before the entries whose names contain it', () => {
    expect(found('results', 'SetMapAreaMarker')).toEqual(['setAreaMarkers', 'setAreaMagicCircle']);
    expect(found('goals', 'findhumans').slice(0, 2)).toEqual(['peopleRevealed', 'peopleNearPeople']);
  });

  it('ignores digits, case and diacritics, and finds nothing by the kind words alone', () => {
    expect(found('goals', 'co 10 MINUT')).toEqual(['timePassed']);
    expect(found('results', 'ZOLNIERZ')).toEqual(['spawnPeople']);
    expect(found('results', 'plemie')).toContain('spawnPeople');
    expect(found('goals', 'ЕЛКА')).toEqual(['seatDefeated']);
    expect(found('results', '传送')).toEqual(['teleportPeople']);
    expect(found('goals', 'warunek')).toEqual([]);
    expect(found('goals', '600')).toEqual([]);
  });

  it('lists the common entries first and leaves out what the picker does not offer', () => {
    expect(found('results', 'spawn').slice(0, 2)).toEqual(['spawnPeople', 'spawnAnimal']);
    expect(found('results', 'spawn')).not.toContain('spawnPerson');
    expect(found('goals', 'construction')).not.toContain('constructionSignAtPoint');
  });

  it('puts an entry whose keywords hold a word ahead of one whose text holds it', () => {
    // „zachowanie” is a keyword of one entry and a word of spawnPeople's sentence.
    expect(found('results', 'zachowanie').slice(0, 2)).toEqual(['addGoodsToStock', 'spawnPeople']);
  });

  it('finds a longer word by a keyword that is its stem, and a keyword by its beginning', () => {
    expect(found('goals', 'minutach')).toEqual(['timePassed']);
    expect(found('results', 'żołn')).toEqual(['spawnPeople']);
  });

  it("finds every kind the game runs by the name the original's script spells it by", () => {
    const missed = (
      table: 'goals' | 'results',
      rows: readonly (readonly [string, ...string[]])[],
      opcodes: Readonly<Record<string, string>>,
    ) =>
      rows.flatMap(([original]) => {
        const kind = Object.keys(opcodes).find((each) => opcodes[each] === original);
        if (kind === undefined) return [`${original}: no kind`];
        if (!runsInGame(table, kind as keyof typeof GOAL_OPCODES)) return [];
        const kinds = searchCatalogue(search, table, original).flatMap((entry) => entryFacts(entry).kinds);
        return kinds.includes(kind) ? [] : [original];
      });
    expect(missed('goals', MISSION_GOALS, GOAL_OPCODES)).toEqual([]);
    expect(missed('results', MISSION_RESULTS, RESULT_OPCODES)).toEqual([]);
  });

  it('offers the unlock shortcut by both original names', () => {
    expect(searchCatalogue(search, 'results', 'AllowHouse')).toContainEqual({
      table: 'shortcuts',
      op: 'unlockHouse',
    });
  });
});
