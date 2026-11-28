import { describe, expect, it } from 'vitest';
import {
  hasHiddenCharacters,
  shownMapText,
  typedMapName,
} from '../../../../src/entries/editor/shell/map-text.js';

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

describe('a map name as its field takes it', () => {
  it('keeps the joiners, tag characters and direction marks of a name, trimmed', () => {
    // A pirate flag (ZWJ sequence), a Persian word with ZWNJ, a Hebrew name with RLM, a flag of tags.
    const names = [
      '\u{1F3F4}\u200d\u2620\ufe0f Piraci',
      'می\u200cخواهم',
      '\u200fשלום',
      '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}',
    ];
    expect(names.map((name) => typedMapName(`  ${name} `))).toEqual(names);
  });

  it('leaves out controls, overrides and unseen spaces, which no name needs', () => {
    expect(typedMapName('\u0000\u202eFiord\u200b Zachodni\u2060')).toBe('Fiord Zachodni');
  });

  it('takes no name made of spaces and characters a reader does not see', () => {
    expect([typedMapName(' \u200b\u2060 '), typedMapName('\u200f\u200e'), typedMapName('')]).toEqual([
      '',
      '',
      '',
    ]);
  });
});
