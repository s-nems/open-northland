import { searchWords } from '@open-northland/ui/parts/name-search';
import { describe, expect, it } from 'vitest';
import { findsWords, foldPhrase, phraseAt } from '../../src/controls/search-words.js';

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
});

it("finds a phrase, its words together, a number it starts with only from a number's first digit", () => {
  const text = foldPhrase('Gracz 30  wyślij\ngrupę');
  expect(phraseAt(text, foldPhrase('gracz 3'))).toBe(0);
  expect(phraseAt(text, foldPhrase('0 wyslij'))).toBe(-1);
  // Words apart and a phrase across two fields are not found.
  expect(phraseAt(text, foldPhrase('gracz wyślij'))).toBe(-1);
  expect(phraseAt(text, foldPhrase('wyślij grupę'))).toBe(-1);
});
