import { describe, expect, it } from 'vitest';
import { mapText, StringsDocument } from '../../src/map-format/strings.js';

const header = { document: 'strings', format: 1, map: 'magiczny_las' } as const;

describe('map texts', () => {
  it('hold at least one language and no empty translation; only a strings record may hold none', () => {
    const text = mapText(64);
    expect(text.safeParse({ ger: 'Wald' }).success).toBe(true);
    expect(text.safeParse({}).success).toBe(false);
    expect(text.safeParse({ pol: 'Las', eng: '' }).success).toBe(false);
    expect(text.safeParse({ xyz: 'Las' }).success).toBe(false);
    expect(StringsDocument.safeParse({ header, texts: { t4: {} } }).success).toBe(true);
    expect(StringsDocument.safeParse({ header, texts: { t4: { pol: '' } } }).success).toBe(false);
  });

  it('refuses a strings document with an unknown field', () => {
    expect(StringsDocument.safeParse({ header, texts: {}, fallback: 'eng' }).success).toBe(false);
  });

  it('caps each translation where the text has a cap', () => {
    const title = mapText(3);
    expect(title.safeParse({ pol: 'Las', eng: 'Woo' }).success).toBe(true);
    expect(title.safeParse({ pol: 'Las', eng: 'Wood' }).success).toBe(false);
  });
});
