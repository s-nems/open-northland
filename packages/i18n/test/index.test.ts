import { afterEach, describe, expect, it } from 'vitest';
import { currentLocale, formatNumber, setActiveLocale } from '../src/index.js';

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
});
