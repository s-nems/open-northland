import { describe, expect, it } from 'vitest';
import {
  BriefingDocument,
  convertedPictureAsset,
  convertedPictureFile,
  uniqueLabel,
} from '../../src/map-format/briefing.js';
import { MAX_LABEL_CHARS } from '../../src/map-format/ids.js';

const header = { document: 'briefing', format: 1, map: 'magiczny_las' } as const;

describe('briefing pages', () => {
  it('is a layout made in the editor or a converted page, never both, and nothing else', () => {
    const layout = [
      { kind: 'title', text: 't1', align: 'center' },
      { kind: 'picture', asset: '0123456789abcdef' },
      { kind: 'body', text: 't2' },
      { kind: 'voice', assets: { pol: 'fedcba9876543210' } },
      { kind: 'blank', lines: 20 },
    ];
    const accepts = (page: object) => BriefingDocument.safeParse({ header, pages: [page] }).success;
    expect(accepts({ id: 'pg1', label: 'Wstęp', layout })).toBe(true);
    expect(accepts({ id: 'pg2', label: 'Strona 2', converted: { pol: [] } })).toBe(true);
    expect(accepts({ id: 'pg1', label: 'Wstęp', layout, converted: { pol: [] } })).toBe(false);
    expect(accepts({ id: 'pg1', label: 'Wstęp', layout: [{ kind: 'blank', lines: 21 }] })).toBe(false);
    expect(accepts({ id: 'pg1', label: 'Wstęp', layout, music: 3 })).toBe(false);
    expect(BriefingDocument.safeParse({ header, pages: [], book: 'history' }).success).toBe(false);
  });

  it('names a spoken line`s speaker as a text of its own, and sets neither it nor a signature apart', () => {
    const accepts = (block: object) =>
      BriefingDocument.safeParse({ header, pages: [{ id: 'pg1', label: 'Wstęp', layout: [block] }] }).success;
    expect(accepts({ kind: 'speech', speaker: 't1', text: 't2' })).toBe(true);
    expect(accepts({ kind: 'signature', text: 't2' })).toBe(true);
    expect(accepts({ kind: 'speech', text: 't2' })).toBe(false);
    expect(accepts({ kind: 'speech', speaker: 'Eryk', text: 't2' })).toBe(false);
    expect(accepts({ kind: 'speech', speaker: 't1', text: 't2', align: 'center' })).toBe(false);
    expect(accepts({ kind: 'signature', text: 't2', color: 'red' })).toBe(false);
  });

  it('gives every voice at least one language, and every language of a converted page a clip', () => {
    const accepts = (page: object) => BriefingDocument.safeParse({ header, pages: [page] }).success;
    const converted = { id: 'pg2', label: 'Strona 2', converted: { pol: [] } };
    expect(accepts({ ...converted, voices: { pol: { '12': '0123456789abcdef' } } })).toBe(true);
    expect(accepts({ ...converted, voices: {} })).toBe(false);
    expect(accepts({ ...converted, voices: { pol: {} } })).toBe(false);
    expect(accepts({ id: 'pg1', label: 'Wstęp', layout: [{ kind: 'voice', assets: {} }] })).toBe(false);
  });

  it('names a converted page`s picture by the asset that holds it', () => {
    const accepts = (file: string) =>
      BriefingDocument.safeParse({
        header,
        pages: [
          {
            id: 'pg2',
            label: 'Strona 2',
            converted: { pol: [{ kind: 'picture', file, width: 3, height: 2 }] },
          },
        ],
      }).success;
    expect(accepts('0123456789abcdef.png')).toBe(true);
    expect(accepts('0123456789abcdef.webp')).toBe(true);
    expect(accepts('0123456789abcdef.ogg')).toBe(false);
    expect(accepts('0123456789abcdef.webp.png')).toBe(false);
    expect(accepts('abc.png')).toBe(false);
    for (const type of ['image/png', 'image/webp'] as const) {
      const id = '0123456789abcdef';
      expect(convertedPictureAsset(convertedPictureFile({ id, type }))).toEqual({ id, type });
    }
    expect(() => convertedPictureAsset('0123456789abcdef.ogg')).toThrow();
    expect(() => convertedPictureAsset('0123456789abcdef')).toThrow();
    expect(accepts('mythology_01.png')).toBe(false);
  });

  it('makes a taken label unique within the label length, never cutting a character in half', () => {
    const kept = MAX_LABEL_CHARS - ' (2)'.length - 1;
    const label = `${'a'.repeat(kept)}😀bbb`;
    expect(label).toHaveLength(MAX_LABEL_CHARS);
    expect(uniqueLabel(label, new Set([label]))).toBe(`${'a'.repeat(kept)} (2)`);
    expect(uniqueLabel('Wstęp', new Set(['Wstęp', 'Wstęp (2)']))).toBe('Wstęp (3)');
  });
});
