import { afterEach, describe, expect, it } from 'vitest';
import { currentLocale, formatDuration, formatNumber, setActiveLocale } from '../src/index.js';

const locale = currentLocale();
afterEach(() => setActiveLocale(locale));

const MINUS = '\u2212';

describe('number formatting', () => {
  it("writes the reader's decimal comma, a real minus, and a plus on a change only when asked", () => {
    setActiveLocale('pol');
    expect(formatNumber(-0.4, 1)).toBe(`${MINUS}0,4`);
    expect(formatNumber(0.7, 1, 0, true, 'exceptZero')).toBe('+0,7');
    expect(formatNumber(0, 1, 0, true, 'exceptZero')).toBe('0');
    setActiveLocale('eng');
    expect(formatNumber(-2.5, 1, 0, true, 'exceptZero')).toBe(`${MINUS}2.5`);
  });

  it('writes a duration in the largest unit it reaches, narrow in a column and short on a label', () => {
    setActiveLocale('eng');
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(210)).toBe('3.5h');
    expect(formatDuration(60, 'short')).toBe('1 hr');
    setActiveLocale('pol');
    expect(formatDuration(45)).toBe('45 min');
    expect(formatDuration(120, 'short')).toBe('2 godz.');
    expect(formatDuration(2 * 24 * 60)).toBe('2 d.');
  });
});
