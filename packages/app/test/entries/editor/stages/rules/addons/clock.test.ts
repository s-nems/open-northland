import { describe, expect, it } from 'vitest';
import { clockText, readClock } from '../../../../../../src/entries/editor/stages/rules/addons/clock.js';

describe('match time', () => {
  it('shows minutes past the hour and two digits of seconds', () => {
    expect(clockText(5400)).toBe('90:00');
    expect(clockText(59)).toBe('0:59');
  });

  it('reads mm:ss or plain seconds, and nothing else', () => {
    expect(readClock(' 90:05 ')).toBe(5405);
    expect(readClock('600')).toBe(600);
    expect(['1:5', '1:60', '-5', '1:00:00', 'pół godziny', ''].map(readClock)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
