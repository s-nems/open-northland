import { describe, expect, it } from 'vitest';
import { hasHiddenCharacters, shownMapText } from '../../../../src/entries/editor/shell/map-text.js';

describe('a map text shown outside a field', () => {
  it('shows a control character as its picture and a direction control as a replacement mark', () => {
    expect(shownMapText('a\u0007b\u007f')).toBe('a␇b␡');
    expect(shownMapText('‮evil⁦x⁩‏')).toBe('�evil�x��');
    expect(shownMapText('Żółw „Bjarni”')).toBe('Żółw „Bjarni”');
    expect([
      hasHiddenCharacters('Żółw „Bjarni”'),
      hasHiddenCharacters('a\nb'),
      hasHiddenCharacters('\u2066'),
    ]).toEqual([false, true, true]);
  });

  it('shows at most a thousand characters of a long text', () => {
    expect(shownMapText('x'.repeat(5000))).toBe(`${'x'.repeat(1000)}…`);
  });
});
