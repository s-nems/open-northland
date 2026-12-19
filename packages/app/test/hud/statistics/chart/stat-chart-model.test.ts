import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  bucketAt,
  bucketDeltas,
  bucketMinutes,
  chartWindow,
  decimate,
  FEW_LABELS_BELOW_PX,
  gridLevels,
  LINE_DASHES,
  labelStepMinutes,
  labelsLevel,
  lineDashes,
  MAX_BARS,
  nearestSample,
  plotRuns,
  spacedStepMinutes,
  sparkSpan,
  spreadLabels,
  stackTops,
  valuesUntil,
  xLabelTicks,
  yScale,
} from '../../../../src/hud/statistics/chart/stat-chart-model.js';

const minutes = (count: number): number => count * TICKS_PER_MINUTE;
const identity = (value: number): number => value;

describe('stat chart model', () => {
  it('spans the range back from now, never before the game, the whole game from its start', () => {
    expect(chartWindow(minutes(25), 10)).toEqual({ fromTick: minutes(15), toTick: minutes(25) });
    expect(chartWindow(minutes(5), 10)).toEqual({ fromTick: 0, toTick: minutes(5) });
    expect(chartWindow(minutes(90), null)).toEqual({ fromTick: 0, toTick: minutes(90) });
  });

  it('labels each fixed range at its own step and the whole game at the step nearest a fifth of it', () => {
    const fixed = [10, 30, 60, 120].map((range) => labelStepMinutes(range, chartWindow(minutes(200), range)));
    expect(fixed).toEqual([2, 5, 10, 20]);
    expect(labelStepMinutes(null, chartWindow(minutes(84), null))).toBe(15);
    expect(labelStepMinutes(null, chartWindow(minutes(400), null))).toBe(60);
    const labels = xLabelTicks(chartWindow(minutes(25), 10), 2);
    expect(labels).toEqual([16, 18, 20, 22, 24].map(minutes));
  });

  it('widens the label step by whole factors on a narrow plot, and keeps it where the labels have room', () => {
    const window = chartWindow(minutes(30), null);
    expect(spacedStepMinutes(5, window, 600, 40)).toBe(5);
    expect(spacedStepMinutes(5, window, 200, 40)).toBe(10);
    expect(spacedStepMinutes(5, chartWindow(0, null), 200, 40)).toBe(5);
  });

  it('tops the y axis at the lowest whole number of round steps over the peak, counts in whole steps', () => {
    expect(yScale(84)).toEqual({ max: 100, step: 25 });
    expect(yScale(220)).toEqual({ max: 250, step: 50 });
    expect(yScale(3153)).toEqual({ max: 4000, step: 1000 });
    expect(yScale(62)).toEqual({ max: 75, step: 25 });
    expect(yScale(3)).toEqual({ max: 3, step: 1 });
    expect(yScale(0)).toEqual({ max: 1, step: 1 });
    expect(yScale(0.3, false)).toEqual({ max: 0.3, step: 0.1 });
  });

  it('names only zero and the top on a low plot, where more labels would touch', () => {
    const scale = { max: 100, step: 25 };
    expect([25, 50, 100].map((level) => labelsLevel(level, scale, FEW_LABELS_BELOW_PX - 1))).toEqual([
      false,
      false,
      true,
    ]);
    expect(labelsLevel(25, scale, FEW_LABELS_BELOW_PX)).toBe(true);
  });

  it('draws bars both ways on two grid lines a side, a count never on a half', () => {
    expect(gridLevels({ max: 50, step: 10 }, false)).toEqual([10, 20, 30, 40, 50]);
    expect(gridLevels({ max: 50, step: 10 }, true)).toEqual([25, 50]);
    expect(gridLevels({ max: 5, step: 1 }, true)).toEqual([5]);
  });

  it('never draws more than thirty bars, whatever the range', () => {
    for (const [range, now] of [
      [10, minutes(500)],
      [30, minutes(500)],
      [60, minutes(500)],
      [120, minutes(500)],
      [null, minutes(500)],
      [null, minutes(7)],
    ] as const) {
      const window = chartWindow(now, range);
      const size = bucketMinutes(range, window);
      expect((window.toTick - window.fromTick) / minutes(size)).toBeLessThanOrEqual(MAX_BARS);
    }
    expect(bucketMinutes(60, chartWindow(minutes(500), 60))).toBe(2);
  });

  it("bars a cumulative counter's growth per bucket, from zero at the game's start", () => {
    const ticks = [1, 2, 3, 4].map(minutes);
    const deaths = [1, 1, 4, 6];
    const window = chartWindow(minutes(4), null);
    expect(bucketDeltas(ticks, deaths, window, 2).map((bar) => bar.value)).toEqual([1, 5]);
  });

  it('opens a range on the first bar its samples can tell, and leaves a missing sample a gap', () => {
    const ticks = [10, 11, 12, 13, 14].map(minutes);
    const counter = [5, 6, null, 9, 9];
    const window = { fromTick: minutes(10) + 1, toTick: minutes(14) };
    const bars = bucketDeltas(ticks, counter, window, 1);
    expect(bars.map((bar) => bar.fromTick)).toEqual([11, 12, 13].map(minutes));
    expect(bars.map((bar) => bar.value)).toEqual([null, null, 0]);
  });

  it('breaks a line at a missing sample instead of bridging it', () => {
    const ticks = [1, 2, 3, 4, 5];
    const runs = plotRuns(ticks, [1, 2, null, 4, 5], { fromTick: 0, toTick: 5 }, identity, identity, 100);
    expect(runs.map((run) => run.map((point) => point.x))).toEqual([
      [1, 2],
      [4, 5],
    ]);
  });

  it("thins a dense line to each pixel column's extremes, keeping a spike", () => {
    const points = Array.from({ length: 40 }, (_, i) => ({ x: i / 4, y: i === 17 ? 90 : 10 }));
    const kept = decimate(points, 10);
    expect(kept.length).toBeLessThan(points.length);
    expect(kept.some((point) => point.y === 90)).toBe(true);
    expect(decimate(points.slice(0, 5), 10)).toHaveLength(5);
  });

  it('stacks layers on each other and loses a sample any layer lacks', () => {
    expect(
      stackTops(
        [
          [1, 2, 3],
          [10, null, 10],
        ],
        3,
      ),
    ).toEqual([
      [1, 2, 3],
      [11, null, 13],
    ]);
  });

  it('reads out the bar the cursor is on, either half of it, and the end bars outside them', () => {
    const bars = [
      { fromTick: 0, toTick: 60, value: 1 },
      { fromTick: 60, toTick: 120, value: 2 },
    ];
    expect([10, 59, 60, 70, 119].map((tick) => bucketAt(bars, tick))).toEqual([0, 0, 1, 1, 1]);
    expect(bucketAt(bars, 500)).toBe(1);
    expect(bucketAt([], 10)).toBe(-1);
  });

  it('snaps the readout to the nearest sample', () => {
    expect(nearestSample([60, 120, 180], 140)).toBe(1);
    expect(nearestSample([], 10)).toBe(-1);
  });

  it('widens a flat sparkline to its least span about its middle', () => {
    expect(sparkSpan([5, 5, 5], 4)).toEqual({ min: 3, max: 7 });
    expect(sparkSpan([0, 10], 4)).toEqual({ min: 0, max: 10 });
  });

  it('keeps the own line solid and hands the others the dashes in order', () => {
    expect(lineDashes([{}, { own: true }, {}])).toEqual(['', '', LINE_DASHES[1]]);
  });

  it('stops a line after its end tick instead of dropping it to zero', () => {
    expect(valuesUntil([60, 120, 180], [5, 6, 0], 120)).toEqual([5, 6, null]);
    expect(valuesUntil([60], [5], undefined)).toEqual([5]);
  });

  it('spreads close labels apart in their order, inside the plot', () => {
    const ys = spreadLabels([50, 52, 10, 99], 10, 0, 100);
    expect(ys).toEqual([50, 60, 10, 99]);
    const crowded = spreadLabels([98, 99, 100], 10, 0, 100);
    expect(crowded).toEqual([80, 90, 100]);
  });
});
