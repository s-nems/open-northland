import { describe, expect, it } from 'vitest';
import { markedTextMarkup } from '../../src/parts/marked-text.js';

describe('a marked text', () => {
  it('reads double stars as bold and single ones as italics, within a line', () => {
    expect(markedTextMarkup('**Druid:** come *closer*, child.')).toBe(
      '<strong>Druid:</strong> come <em>closer</em>, child.',
    );
    expect(markedTextMarkup('2 * 3 = 6\nand *so\non*')).toBe('2 * 3 = 6\nand *so\non*');
  });

  it("escapes the author's own markup", () => {
    expect(markedTextMarkup('<img src=x> **<b>**')).toBe('&lt;img src=x&gt; <strong>&lt;b&gt;</strong>');
  });
});
