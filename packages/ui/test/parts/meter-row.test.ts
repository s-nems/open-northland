// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createMeterRow, meterStops } from '../../src/parts/meter-row.js';

describe('meter row', () => {
  it('moves the 100% mark in from the end once the level passes it', () => {
    expect(meterStops(40)).toEqual({ level: '40%', surplus: '40%' });
    expect(meterStops(100)).toEqual({ level: '100%', surplus: '100%' });
    expect(meterStops(125)).toEqual({ level: '80%', surplus: '100%' });
  });

  it('prints the real percent and marks the row only while it is over full', () => {
    const row = createMeterRow();
    row.update({ label: 'Health', pct: 125, tooltip: '' });
    expect(row.element.querySelector('b')?.textContent).toBe('125%');
    expect(row.element.classList.contains('on-meter-row--over')).toBe(true);
    row.update({ label: 'Health', pct: 100, tooltip: '' });
    expect(row.element.classList.contains('on-meter-row--over')).toBe(false);
  });
});
