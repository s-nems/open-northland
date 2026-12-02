import { describe, expect, it } from 'vitest';
import {
  findsWords,
  foldPhrase,
  phraseAt,
  phraseIn,
  textWords,
  wordRank,
} from '../../../src/editor/controls/search-words.js';
import { searchWords } from '../../../src/hud/dom/parts/name-search.js';

describe('a word found by its start, its stem or inside a word', () => {
  const finds = (text: string, query: string): boolean => findsWords(text, searchWords(query));

  it('finds a Polish plural by its stem and a word by its start, never a near word', () => {
    expect([finds('Buk 1', 'buki'), finds('Mur lochu', 'mury'), finds('Skrzynia', 'skrzynie')]).toEqual([
      true,
      true,
      true,
    ]);
    expect([
      finds('Wrak statku 1', 'statek'),
      finds('Łódka 2', 'lodz'),
      finds('Złoże złota', 'zloto'),
    ]).toEqual([true, true, true]);
    expect([finds('Drewniane drzewa', 'drzwi'), finds('Złoże gliny', 'zloto')]).toEqual([false, false]);
  });

  it('finds an English plural and a German compound', () => {
    expect([
      finds('Bush 1', 'bushes'),
      finds('Holztür, offen', 'tür'),
      finds('Kerkermauer', 'mauer'),
    ]).toEqual([true, true, true]);
  });

  it('ranks a start above a stem above a find inside a word', () => {
    const rank = (text: string, query: string): number => wordRank(textWords(text), query);
    expect(rank('Tür', 'tur')).toBeGreaterThan(rank('Buk', 'buki'));
    expect(rank('Buk', 'buki')).toBeGreaterThan(rank('Holztür', 'tur'));
    expect(rank('Holztür', 'tur')).toBeGreaterThan(0);
  });
});

it("finds a phrase, its words together, a number it starts with only from a number's first digit", () => {
  const text = foldPhrase('Gracz 30  wyślij\ngrupę');
  expect(phraseAt(text, foldPhrase('gracz 3'))).toBe(0);
  expect(phraseAt(text, foldPhrase('0 wyslij'))).toBe(-1);
  // Words apart and a phrase across two fields are not found.
  expect(phraseAt(text, foldPhrase('gracz wyślij'))).toBe(-1);
  expect(phraseAt(text, foldPhrase('wyślij grupę'))).toBe(-1);
});

it('finds a phrase in the text as written, its diacritics and doubled spaces kept', () => {
  const text = 'Gracz 3  dostaje: Żółw';
  const found = phraseIn(text, foldPhrase('3 dostaje: zolw'));
  expect(found === null ? null : text.slice(found.start, found.end)).toBe('3  dostaje: Żółw');
  expect(phraseIn(text, foldPhrase('13'))).toBeNull();
});
