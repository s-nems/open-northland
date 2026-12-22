// @vitest-environment jsdom

import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createStatChart } from '../../../../src/hud/statistics/chart/stat-chart.js';

const MINUTE = TICKS_PER_MINUTE;
const TICKS = [MINUTE, 2 * MINUTE, 3 * MINUTE];

const yLabels = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('.on-chart__ylabel')].map((label) => label.textContent ?? '');

describe('stat chart', () => {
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
