import { describe, expect, it } from 'vitest';
import { hasHiddenCharacters, shownMapText } from '../../../../src/entries/editor/shell/map-text.js';

describe('a map text shown outside a field', () => {
  it('shows a control character as its picture and an unseen character as a mark where it stands', () => {
    expect(shownMapText('a\u0007b\u007f')).toBe('a␇b␡');
    expect(shownMapText('‮evil⁦x⁩‏')).toBe('�evil�x��');
    expect(shownMapText('a​b﻿c\u{e0041}')).toBe('a�b�c�');
    expect(shownMapText('Żółw „Bjarni”')).toBe('Żółw „Bjarni”');
  });

  it('keeps a line break where the text holds lines, and marks it elsewhere', () => {
    expect(shownMapText('a\nb', { lineBreaks: true })).toBe('a\nb');
    expect(shownMapText('a\nb')).toBe('a␊b');
    expect([hasHiddenCharacters('a\nb', { lineBreaks: true }), hasHiddenCharacters('a\nb')]).toEqual([
      false,
      true,
    ]);
    expect(hasHiddenCharacters('Żółw „Bjarni”')).toBe(false);
  });

  it('shows at most a thousand code points of a long text, never half a pair', () => {
    expect(shownMapText('x'.repeat(5000))).toBe(`${'x'.repeat(1000)}…`);
    expect(shownMapText(`${'x'.repeat(999)}😀😀`)).toBe(`${'x'.repeat(999)}😀…`);
  });
});
