import { describe, expect, it } from 'vitest';
import { cappedReply, HARD_CAP_CHARS } from '../../src/budget/budget.js';

describe('the hard cap', () => {
  it('cuts a reply past it and says so', () => {
    const reply = cappedReply({ text: 'y'.repeat(HARD_CAP_CHARS * 2), isError: false });
    expect(reply.text.length).toBe(HARD_CAP_CHARS);
    expect(reply.text).toMatch(/cut at the 45,000-character cap; narrow the call\]$/);
  });

  it('keeps the first and last lines it is given whole, cutting between them at a line end', () => {
    const rows = Array.from({ length: HARD_CAP_CHARS / 10 }, (_, at) => `row ${at}`.padEnd(20, '.'));
    const text = ['header', ...rows, 'applied at rev 3'].join('\n');
    const reply = cappedReply({ text, isError: false }, { head: 1, tail: 1 });
    const lines = reply.text.split('\n');
    expect(reply.text.length).toBeLessThanOrEqual(HARD_CAP_CHARS);
    expect(lines[0]).toBe('header');
    expect(lines.at(-1)).toBe('applied at rev 3');
    expect(lines.at(-2)).toMatch(/^\[cut at the 45,000-character cap/);
    expect(lines.slice(1, -2).every((line) => line.length === 20)).toBe(true);
  });
});
