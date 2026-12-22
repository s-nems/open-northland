// @vitest-environment jsdom

import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createStatChart } from '../../../../src/hud/statistics/chart/stat-chart.js';

const MINUTE = TICKS_PER_MINUTE;
const TICKS = [MINUTE, 2 * MINUTE, 3 * MINUTE];

const yLabels = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('.on-chart__ylabel')].map((label) => label.textContent ?? '');

describe('stat chart', () => {
  it('switches series on and off from its legend keys, keeping the choice for a chart drawn afresh', () => {
    const toggles = new Map<string, boolean>();
    const data = {
      ticks: TICKS,
      series: [
        { id: 'adults', label: 'Adults', values: [4, 5, 6] },
        { id: 'housed', label: 'Housed', values: [4, 4, 8], reference: true },
        { id: 'born', label: 'Born', values: [0, 20, 40], reference: true, tone: 'gain', startsOff: true },
      ] as const,
      nowTick: 3 * MINUTE + 1,
      rangeMinutes: null,
    };
    const draw = () => {
      const chart = createStatChart({ kind: 'stack', label: 'People', width: 300, height: 120, toggles });
      chart.update(data);
      return chart;
    };
    const drawnIds = (chart: ReturnType<typeof draw>): (string | null)[] =>
      [...chart.element.querySelectorAll('[data-series]')].map((node) => node.getAttribute('data-series'));
    const keys = (chart: ReturnType<typeof draw>): HTMLButtonElement[] => [
      ...chart.element.querySelectorAll<HTMLButtonElement>('.on-chart__key'),
    ];
    const chart = draw();
    // A series that starts off is keyed but not drawn, nor scaled to.
    expect(keys(chart).map((key) => key.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'false']);
    expect(drawnIds(chart)).toEqual(['adults', 'housed']);
    expect(yLabels(chart.element)).not.toContain('40');
    keys(chart)[2]?.click();
    keys(chart)[0]?.click();
    expect(drawnIds(chart)).toEqual(['housed', 'born']);
    expect(chart.element.querySelector('.on-chart__reference--gain')).not.toBeNull();
    // The last series drawn stays on.
    keys(chart)[1]?.click();
    keys(chart)[2]?.click();
    expect(drawnIds(chart)).toEqual(['born']);
    expect(drawnIds(draw())).toEqual(['born']);
  });
});
