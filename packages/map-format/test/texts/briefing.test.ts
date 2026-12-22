import { describe, expect, it } from 'vitest';
import { MAX_LABEL_CHARS } from '../../src/ids.js';
import { bookPictureAsset, bookPictureFile, uniqueLabel } from '../../src/texts/briefing.js';

describe('briefing pages', () => {
  it('names the mission book`s picture file by the asset that holds it', () => {
    for (const type of ['image/png', 'image/webp'] as const) {
      const id = '0123456789abcdef';
      expect(bookPictureAsset(bookPictureFile({ id, type }))).toEqual({ id, type });
    }
    expect(() => bookPictureAsset('0123456789abcdef.ogg')).toThrow();
    expect(() => bookPictureAsset('0123456789abcdef')).toThrow();
  });

  it('makes a taken label unique within the label length, never cutting a character in half', () => {
    const kept = MAX_LABEL_CHARS - ' (2)'.length - 1;
    const label = `${'a'.repeat(kept)}😀bbb`;
    expect(label).toHaveLength(MAX_LABEL_CHARS);
    expect(uniqueLabel(label, new Set([label]))).toBe(`${'a'.repeat(kept)} (2)`);
    expect(uniqueLabel('Wstęp', new Set(['Wstęp', 'Wstęp (2)']))).toBe('Wstęp (3)');
  });
});
