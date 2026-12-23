import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  bucketAt,
  bucketDeltas,
  chartWindow,
  plotRuns,
  stackTops,
} from '../../../../src/hud/statistics/chart/stat-chart-model.js';

const minutes = (count: number): number => count * TICKS_PER_MINUTE;
const identity = (value: number): number => value;

describe('stat chart model', () => {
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
});
