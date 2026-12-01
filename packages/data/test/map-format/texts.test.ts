import { describe, expect, it } from 'vitest';
import { MAX_RECORD_LANGUAGES } from '../../src/map-format/canonical.js';
import { mapText, TextsDocument, textLanguages } from '../../src/map-format/texts.js';
import { MAP_FORMAT_VERSION } from '../../src/map-format/version.js';

const header = { document: 'texts', format: MAP_FORMAT_VERSION, map: 'magiczny_las' } as const;

describe('map texts', () => {
  it('hold at least one language and no empty translation; only a texts record may hold none', () => {
    const text = mapText(64);
    expect(text.safeParse({ ger: 'Wald' }).success).toBe(true);
    expect(text.safeParse({}).success).toBe(false);
    expect(text.safeParse({ pol: 'Las', eng: '' }).success).toBe(false);
    expect(text.safeParse({ Pol: 'Las' }).success).toBe(false);
    expect(TextsDocument.safeParse({ header, texts: { t4: {} } }).success).toBe(true);
    expect(TextsDocument.safeParse({ header, texts: { t4: { pol: '' } } }).success).toBe(false);
  });

  it('keep a language this release does not know after the known ones, which readers pass over', () => {
    const text = mapText(64);
    const read = text.parse({ zza: 'Z', fin: 'Metsä', eng: 'Forest', pol: 'Las' });
    expect(JSON.stringify(read)).toBe('{"pol":"Las","eng":"Forest","fin":"Metsä","zza":"Z"}');
    expect(text.safeParse({ fin: 'Metsä' }).success).toBe(true);
    const codes = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, at) => [
          `a${String.fromCharCode(97 + Math.floor(at / 26))}${String.fromCharCode(97 + (at % 26))}`,
          'x',
        ]),
      );
    // A document holds a record of at most so many languages.
    const holds = (count: number) => TextsDocument.safeParse({ header, texts: { t1: codes(count) } }).success;
    expect([holds(MAX_RECORD_LANGUAGES), holds(MAX_RECORD_LANGUAGES + 1)]).toEqual([true, false]);
    const document = TextsDocument.parse({ header, texts: { t1: { fin: 'Metsä', ger: 'Wald' } } });
    expect(textLanguages(document)).toEqual(['ger']);
  });

  it('refuses a texts document with an unknown field', () => {
    expect(TextsDocument.safeParse({ header, texts: {}, fallback: 'eng' }).success).toBe(false);
  });

  it('caps each translation where the text has a cap', () => {
    const title = mapText(3);
    expect(title.safeParse({ pol: 'Las', eng: 'Woo' }).success).toBe(true);
    expect(title.safeParse({ pol: 'Las', eng: 'Wood' }).success).toBe(false);
  });
});
