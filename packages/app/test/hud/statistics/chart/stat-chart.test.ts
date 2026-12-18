// @vitest-environment jsdom

import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createStatChart } from '../../../../src/hud/statistics/chart/stat-chart.js';

const MINUTE = TICKS_PER_MINUTE;
const TICKS = [MINUTE, 2 * MINUTE, 3 * MINUTE];
const MADE_COLOUR = 0x4f6e3c;

const yLabels = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('.on-chart__ylabel')].map((label) => label.textContent ?? '');

describe('stat chart', () => {
  it('draws a two-way chart of nothing but zeros on its zero line alone', () => {
    const chart = createStatChart({
      kind: 'bars',
      label: 'Births and deaths',
      width: 300,
      height: 120,
      empty: '',
    });
    chart.update({
      ticks: TICKS,
      series: [
        { id: 'born', label: 'Born', values: [0, 0, 0] },
        { id: 'died', label: 'Died', values: [0, 0, 0], down: true },
      ],
      nowTick: 3 * MINUTE + 1,
      rangeMinutes: null,
    });
    expect(yLabels(chart.element)).toEqual(['0']);
  });

  it("keys a coloured line in the legend by the line's own colour", () => {
    const chart = createStatChart({ kind: 'line', label: 'Flow', width: 300, height: 120, empty: '' });
    chart.update({
      ticks: TICKS,
      series: [
        { id: 'made', label: 'Made', values: [1, 2, 3], colour: MADE_COLOUR, own: true },
        { id: 'used', label: 'Used', values: [0, 1, 1] },
      ],
      nowTick: 3 * MINUTE + 1,
      rangeMinutes: null,
    });
    const swatch = chart.element.querySelector<HTMLElement>('.on-chart__legend .on-chart__swatch');
    expect(swatch?.style.getPropertyValue('--series')).toBe('#4f6e3c');
    expect(swatch?.classList.contains('on-chart__swatch--player')).toBe(true);
  });
});
