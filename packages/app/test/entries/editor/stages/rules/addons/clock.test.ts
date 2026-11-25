import { describe, expect, it } from 'vitest';
import { clockText, readClock } from '../../../../../../src/entries/editor/stages/rules/addons/clock.js';

describe('match time', () => {
  it('shows mm:ss within the first hour and h:mm:ss past it', () => {
    expect(clockText(59)).toBe('0:59');
    expect(clockText(3599)).toBe('59:59');
    expect(clockText(5405)).toBe('1:30:05');
  });

  it('reads h:mm:ss, mm:ss or plain seconds, and nothing else', () => {
    expect(readClock(' 1:30:05 ')).toBe(5405);
    expect(readClock('90:05')).toBe(5405);
    expect(readClock('600')).toBe(600);
    expect(['1:5', '1:60', '-5', '1:60:00', '7.5', 'pół godziny', ''].map(readClock)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
