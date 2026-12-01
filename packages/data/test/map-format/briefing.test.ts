import { describe, expect, it } from 'vitest';
import {
  BriefingDocument,
  bookPictureAsset,
  bookPictureFile,
  uniqueLabel,
} from '../../src/map-format/briefing.js';
import { MAX_LABEL_CHARS } from '../../src/map-format/ids.js';
import { MAP_FORMAT_VERSION } from '../../src/map-format/version.js';

const header = { document: 'briefing', format: MAP_FORMAT_VERSION, map: 'magiczny_las' } as const;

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

  it('gives every editor page voice at least one language, and a converted voice one recording or none', () => {
    const accepts = (page: object) => BriefingDocument.safeParse({ header, pages: [page] }).success;
    const converted = (block: object) => ({ id: 'pg2', label: 'Strona 2', converted: { pol: [block] } });
    expect(accepts(converted({ kind: 'voice', asset: '0123456789abcdef' }))).toBe(true);
    expect(accepts(converted({ kind: 'voice' }))).toBe(true);
    expect(accepts(converted({ kind: 'voice', assets: { pol: '0123456789abcdef' } }))).toBe(false);
    expect(accepts({ id: 'pg1', label: 'Wstęp', layout: [{ kind: 'voice', assets: {} }] })).toBe(false);
  });

  it('names a converted page`s blocks, with no tuple and no number the game reads as a code', () => {
    const accepts = (block: object) =>
      BriefingDocument.safeParse({
        header,
        pages: [{ id: 'pg2', label: 'Strona 2', converted: { pol: [block] } }],
      }).success;
    expect(accepts({ kind: 'paragraph', style: 'body', words: 'Eryk', align: 'center', color: 'red' })).toBe(
      true,
    );
    expect(accepts({ kind: 'picture', asset: '0123456789abcdef' })).toBe(true);
    expect(accepts({ kind: 'lookAt', hx: 4, hy: 6 })).toBe(true);
    expect(accepts({ kind: 'lookAtGroup', group: 'g2' })).toBe(true);
    expect(accepts({ kind: 'views', views: [{ kind: 'node', hx: 1, hy: 2 }, { kind: 'empty' }] })).toBe(true);
    expect(accepts({ kind: 'views', views: [] })).toBe(false);
    expect(accepts({ kind: 'text', style: 'body', text: 'Eryk' })).toBe(false);
    expect(accepts({ kind: 'paragraph', style: 'body', words: 'Eryk', link: 'pg3' })).toBe(false);
    expect(accepts({ kind: 'picture', file: '0123456789abcdef.png', width: 3, height: 2 })).toBe(false);
    expect(accepts({ kind: 'callback', args: [1000, 4, 6] })).toBe(false);
    expect(accepts({ kind: 'icons', icons: [[1, 4, 6, 0]] })).toBe(false);
    expect(accepts({ kind: 'lookAtGroup', group: 7 })).toBe(false);
  });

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
