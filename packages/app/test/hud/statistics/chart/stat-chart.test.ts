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

  it('keeps each stack layer its colour while another is switched off, and lists the layers top down', () => {
    const chart = createStatChart({ kind: 'stack', label: 'People', width: 300, height: 120 });
    document.body.append(chart.element);
    const data = {
      ticks: TICKS,
      series: [
        { id: 'soldiers', label: 'Soldiers', values: [1, 1, 1] },
        { id: 'men', label: 'Men', values: [2, 2, 2] },
        { id: 'women', label: 'Women', values: [3, 3, 3] },
      ],
      nowTick: 3 * MINUTE + 1,
      rangeMinutes: null,
    };
    chart.update(data);
    const keys = (): HTMLButtonElement[] => [
      ...chart.element.querySelectorAll<HTMLButtonElement>('.on-chart__key'),
    ];
    const layerOf = (id: string): string | undefined =>
      chart.element
        .querySelector(`[data-series="${id}"]`)
        ?.getAttribute('class')
        ?.match(/on-chart__layer--\d/)?.[0];
    const swatchOf = (key: HTMLButtonElement | undefined): string | undefined =>
      key?.querySelector('.on-chart__swatch')?.className.match(/on-chart__swatch--layer-\d/)?.[0];
    expect(keys().map((key) => key.textContent)).toEqual(['Women', 'Men', 'Soldiers']);
    expect([layerOf('women'), swatchOf(keys()[0])]).toEqual([
      'on-chart__layer--2',
      'on-chart__swatch--layer-2',
    ]);

    // The pressed key keeps the focus, so a second press switches the layer back on.
    const soldiers = keys()[2];
    soldiers?.focus();
    soldiers?.click();
    expect(document.activeElement).toBe(soldiers);
    expect(layerOf('soldiers')).toBeUndefined();
    expect([layerOf('women'), swatchOf(keys()[0])]).toEqual([
      'on-chart__layer--2',
      'on-chart__swatch--layer-2',
    ]);
    soldiers?.click();
    expect(layerOf('soldiers')).toBe('on-chart__layer--0');
    chart.dispose();
  });

  it("keeps a marker's node across draws, its words on the tip layer's attribute", () => {
    const chart = createStatChart({ kind: 'bars', label: 'Fights', width: 300, height: 120 });
    const data = {
      ticks: TICKS,
      series: [{ id: 'kills', label: 'Killed', values: [0, 1, 2] }],
      nowTick: 3 * MINUTE + 1,
      rangeMinutes: null,
      markers: [{ tick: 2 * MINUTE, kind: 'peace', label: 'End of the peace' }],
    } as const;
    chart.update(data);
    const marker = chart.element.querySelector<HTMLElement>('.on-chart__marker');
    expect(marker?.dataset.tip).toBe('End of the peace');
    expect(marker?.title).toBe('');
    chart.update({ ...data, nowTick: 3 * MINUTE + 2 });
    expect(chart.element.querySelector('.on-chart__marker')).toBe(marker);
  });
});
