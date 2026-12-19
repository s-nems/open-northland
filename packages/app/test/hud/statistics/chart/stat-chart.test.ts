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

  it('draws its empty axes before the first sample, even with a sentence for an all-zero range', () => {
    const chart = createStatChart({ kind: 'stack', label: 'People', width: 300, height: 120, flat: 'Zeros' });
    chart.update({
      ticks: [],
      series: [{ id: 'adults', label: 'Adults', values: [] }],
      nowTick: 1,
      rangeMinutes: null,
    });
    expect(chart.element.querySelector<HTMLElement>('.on-chart__plot')?.hidden).toBe(false);
    expect(chart.element.querySelector<HTMLElement>('.on-chart__empty')?.hidden).toBe(true);
    expect(chart.element.querySelector('.on-chart__axis')).not.toBeNull();
  });

  it("keys a coloured line in the legend by the line's own colour", () => {
    const chart = createStatChart({ kind: 'line', label: 'Flow', width: 300, height: 120 });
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

  it('lists the readout largest first with its parts, and keeps a hidden line out of it', () => {
    const chart = createStatChart({
      kind: 'line',
      label: 'Points',
      width: 300,
      height: 120,
      readout: { byValue: true, parts: { labels: ['A', 'B'], of: (id) => (id === 'low' ? [1, 1] : [5, 4]) } },
    });
    document.body.append(chart.element);
    chart.update({
      ticks: TICKS,
      series: [
        { id: 'low', label: 'Low', values: [1, 2, 2] },
        { id: 'high', label: 'High', values: [3, 9, 9] },
        { id: 'off', label: 'Off', values: [50, 50, 50], hidden: true },
      ],
      nowTick: 3 * MINUTE + 1,
      rangeMinutes: null,
    });
    const plot = chart.element.querySelector<HTMLElement>('.on-chart__plot');
    plot?.focus();
    plot?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    const names = [...chart.element.querySelectorAll('.on-chart__readout-name')].map((n) => n.textContent);
    expect(names).toEqual(['High', 'Low']);
    const parts = [...chart.element.querySelectorAll('.on-chart__readout-part')].map((n) => n.textContent);
    expect(parts).toEqual(['A', 'B', '5', '4', '1', '1']);
    chart.element.remove();
  });

  it('keeps each line its dash while another line is hidden', () => {
    const chart = createStatChart({ kind: 'line', label: 'Lines', width: 300, height: 120 });
    const series = (hidden: boolean) => [
      { id: 'a', label: 'A', values: [1, 2, 3], hidden },
      { id: 'b', label: 'B', values: [1, 2, 3] },
    ];
    const dashOfB = (): string | null | undefined =>
      chart.element.querySelector('[data-series="b"] path')?.getAttribute('stroke-dasharray');
    chart.update({ ticks: TICKS, series: series(false), nowTick: 3 * MINUTE + 1, rangeMinutes: null });
    const shown = dashOfB();
    chart.update({ ticks: TICKS, series: series(true), nowTick: 3 * MINUTE + 1, rangeMinutes: null });
    expect(dashOfB()).toBe(shown);
    expect(chart.element.querySelector('[data-series="a"]')).toBeNull();
  });
});
