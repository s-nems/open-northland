import { TICKS_PER_MINUTE } from '@open-northland/sim';

/**
 * The statistics chart's arithmetic, free of the DOM: the time window, axis steps, bar buckets, gaps,
 * decimation and stacking. Times are ticks, ranges game minutes (`null` is the whole game).
 */

export type ChartKind = 'line' | 'stack' | 'bars';

/** Series a chart of each kind draws at most; more would not read apart. A stack also takes one
 *  reference line beside its layers. */
export const CHART_SERIES_LIMIT: Readonly<Record<ChartKind, number>> = { line: 8, stack: 4, bars: 2 };

/** The ticks a chart spans: the range back from now, never before the game's start. */
export interface ChartWindow {
  readonly fromTick: number;
  readonly toTick: number;
}

export function chartWindow(nowTick: number, rangeMinutes: number | null): ChartWindow {
  const fromTick = rangeMinutes === null ? 0 : Math.max(0, nowTick - rangeMinutes * TICKS_PER_MINUTE);
  return { fromTick, toTick: Math.max(nowTick, fromTick) };
}

/** Minutes between two x labels for each fixed range, which keeps four to six labels. */
const RANGE_LABEL_STEP: ReadonlyMap<number, number> = new Map([
  [10, 2],
  [30, 5],
  [60, 10],
  [120, 20],
]);
/** The whole game's label steps: the one nearest a fifth of the game, a minute or two while it is
 *  young. */
const WHOLE_GAME_LABEL_STEPS = [1, 2, 5, 10, 15, 30, 60, 120] as const;
const LABELS_WANTED = 5;

function nearest(options: readonly number[], target: number): number {
  let best = options[0] ?? target;
  for (const option of options) if (Math.abs(option - target) < Math.abs(best - target)) best = option;
  return best;
}

export function labelStepMinutes(rangeMinutes: number | null, window: ChartWindow): number {
  const fixed = rangeMinutes === null ? undefined : RANGE_LABEL_STEP.get(rangeMinutes);
  if (fixed !== undefined) return fixed;
  const spanMinutes = (window.toTick - window.fromTick) / TICKS_PER_MINUTE;
  return nearest(WHOLE_GAME_LABEL_STEPS, spanMinutes / LABELS_WANTED);
}

/** `stepMinutes` widened by a whole factor until two labels stand `minGapPx` apart on a plot `plotPx`
 *  wide, so a narrow chart thins its labels instead of running them together. */
export function spacedStepMinutes(
  stepMinutes: number,
  window: ChartWindow,
  plotPx: number,
  minGapPx: number,
): number {
  const spanMinutes = (window.toTick - window.fromTick) / TICKS_PER_MINUTE;
  if (spanMinutes <= 0 || plotPx <= 0) return stepMinutes;
  const gapPx = (stepMinutes / spanMinutes) * plotPx;
  return stepMinutes * Math.max(1, Math.ceil(minGapPx / gapPx));
}

/** The ticks of the x labels: every whole multiple of `stepMinutes` inside the window. */
export function xLabelTicks(window: ChartWindow, stepMinutes: number): number[] {
  const step = stepMinutes * TICKS_PER_MINUTE;
  const labels: number[] = [];
  for (let tick = Math.ceil(window.fromTick / step) * step; tick <= window.toTick; tick += step) {
    labels.push(tick);
  }
  return labels;
}

/** The y axis: from 0 to `max`, a grid line every `step`. */
export interface YScale {
  readonly max: number;
  readonly step: number;
}

/** The grid steps' leading digits, each times a power of ten. */
const STEP_LEADS = [1, 2, 2.5, 5] as const;
/** The most grid steps from zero to the maximum, and the count the scale aims at among equal maxima. */
const MAX_INTERVALS = 5;
const AIMED_INTERVALS = 3.5;
const DECADE = 10;
/** Significant digits a step times a count keeps, which drops the binary noise of a decimal step. */
const STEP_DIGITS = 12;

/**
 * The y axis for values up to `peak`: a step of 1, 2, 2.5 or 5 times a power of ten and the lowest
 * whole number of steps that holds the peak, at most five; among equal maxima the one nearest three or
 * four steps. 220 gives 250 by fifties, 3153 gives 4000 by thousands, 62 gives 75 by 25s. Counts
 * (`integer`) never take a fractional step.
 */
export function yScale(peak: number, integer = true): YScale {
  const wanted = Math.max(peak, integer ? 1 : Number.MIN_VALUE);
  const top = Math.floor(Math.log10(wanted));
  let best: YScale | null = null;
  let bestIntervals = 0;
  for (let power = top - 1; power <= top + 1; power++) {
    for (const lead of STEP_LEADS) {
      const step = Number((lead * DECADE ** power).toPrecision(STEP_DIGITS));
      if (integer && !Number.isInteger(step)) continue;
      const intervals = Math.ceil(Number((wanted / step).toPrecision(STEP_DIGITS)));
      if (intervals > MAX_INTERVALS) continue;
      const max = Number((intervals * step).toPrecision(STEP_DIGITS));
      const better =
        best === null ||
        max < best.max ||
        (max === best.max &&
          Math.abs(intervals - AIMED_INTERVALS) < Math.abs(bestIntervals - AIMED_INTERVALS));
      if (better) {
        best = { max, step };
        bestIntervals = intervals;
      }
    }
  }
  return best ?? { max: wanted, step: wanted };
}

/**
 * The levels above zero the grid draws a line at: every step, or for bars both ways about a middle axis,
 * which has half the height a side, the maximum and its half, a count's half only when whole.
 */
export function gridLevels(scale: YScale, twoWay: boolean, integer = true): number[] {
  if (twoWay) {
    const half = scale.max / 2;
    return integer && !Number.isInteger(half) ? [scale.max] : [half, scale.max];
  }
  const levels: number[] = [];
  for (let value = scale.step; value <= scale.max + scale.step / 2; value += scale.step) {
    levels.push(Number(value.toPrecision(STEP_DIGITS)));
  }
  return levels;
}

/** Design px of a plot under which the y axis names only zero and the maximum: more labels would touch. */
export const FEW_LABELS_BELOW_PX = 110;

/** Whether a grid level at `level` carries a label on a plot `heightPx` tall. */
export function labelsLevel(level: number, scale: YScale, heightPx: number): boolean {
  return heightPx >= FEW_LABELS_BELOW_PX || level === scale.max;
}

/** Minutes a bar holds for each fixed range; at most {@link MAX_BARS} bars in any range. */
const RANGE_BUCKET: ReadonlyMap<number, number> = new Map([
  [10, 1],
  [30, 1],
  [60, 2],
  [120, 5],
]);
const WHOLE_GAME_BUCKETS = [1, 2, 5, 10, 15, 30, 60, 120] as const;
export const MAX_BARS = 30;

export function bucketMinutes(rangeMinutes: number | null, window: ChartWindow): number {
  const fixed = rangeMinutes === null ? undefined : RANGE_BUCKET.get(rangeMinutes);
  if (fixed !== undefined) return fixed;
  const spanMinutes = (window.toTick - window.fromTick) / TICKS_PER_MINUTE;
  return WHOLE_GAME_BUCKETS.find((size) => spanMinutes / size <= MAX_BARS) ?? spanMinutes / MAX_BARS;
}

/** One bar: what a counter grew by from `fromTick` to `toTick`; null where a sample is missing. */
export interface Bucket {
  readonly fromTick: number;
  readonly toTick: number;
  readonly value: number | null;
}

/** The value of a counter at `tick`: its last sample at or before it, zero before the game's first
 *  sample when the view starts at the game's start, null otherwise. */
function counterAt(
  ticks: readonly number[],
  values: readonly (number | null)[],
  tick: number,
  fromGameStart: boolean,
): number | null {
  let found: number | null = fromGameStart ? 0 : null;
  for (const [index, at] of ticks.entries()) {
    if (at > tick) break;
    found = values[index] ?? null;
  }
  return found;
}

/**
 * Bars over `window` from a cumulative counter sampled at `ticks`: buckets on whole multiples of
 * `minutes`, each the counter's growth across it. A bucket starts at the first boundary the view can
 * read, so a range never opens on a bar it cannot know; the last one ends at the window's end.
 */
export function bucketDeltas(
  ticks: readonly number[],
  cumulative: readonly (number | null)[],
  window: ChartWindow,
  minutes: number,
): Bucket[] {
  const size = minutes * TICKS_PER_MINUTE;
  const fromGameStart = window.fromTick === 0;
  const firstKnown = fromGameStart ? 0 : (ticks.find((tick) => tick >= window.fromTick) ?? window.toTick);
  const buckets: Bucket[] = [];
  for (let start = Math.ceil(firstKnown / size) * size; start < window.toTick; start += size) {
    const end = Math.min(start + size, window.toTick);
    const before = counterAt(ticks, cumulative, start, fromGameStart);
    const after = counterAt(ticks, cumulative, end, fromGameStart);
    buckets.push({
      fromTick: start,
      toTick: end,
      value: before === null || after === null ? null : after - before,
    });
  }
  return buckets;
}

/** The bar whose span holds `tick`, or the nearest one for a tick outside every bar; -1 without bars. */
export function bucketAt(buckets: readonly Bucket[], tick: number): number {
  const at = buckets.findIndex((bar) => tick < bar.toTick);
  return at < 0 ? buckets.length - 1 : at;
}

export interface ChartPoint {
  readonly x: number;
  readonly y: number;
}

/**
 * The drawn points of one series, split where a sample is missing; samples outside the window are
 * left out. Over one sample per two pixels a run keeps only each pixel column's lowest and highest
 * point, in the order they occur, so a spike survives decimation.
 */
export function plotRuns(
  ticks: readonly number[],
  values: readonly (number | null)[],
  window: ChartWindow,
  xOf: (tick: number) => number,
  yOf: (value: number) => number,
  widthPx: number,
): ChartPoint[][] {
  const runs: ChartPoint[][] = [];
  let run: ChartPoint[] = [];
  for (const [index, tick] of ticks.entries()) {
    if (tick < window.fromTick || tick > window.toTick) continue;
    const value = values[index] ?? null;
    if (value === null) {
      if (run.length > 0) runs.push(run);
      run = [];
      continue;
    }
    run.push({ x: xOf(tick), y: yOf(value) });
  }
  if (run.length > 0) runs.push(run);
  return runs.map((points) => decimate(points, widthPx));
}

/** Samples per pixel above which a line is thinned to each column's extremes. */
const PX_PER_SAMPLE = 2;

export function decimate(points: readonly ChartPoint[], widthPx: number): ChartPoint[] {
  if (points.length <= widthPx / PX_PER_SAMPLE) return [...points];
  const kept: ChartPoint[] = [];
  let column: ChartPoint[] = [];
  const flush = (): void => {
    const [head] = column;
    if (head === undefined) return;
    let low = head;
    let high = head;
    for (const point of column) {
      if (point.y > low.y) low = point;
      if (point.y < high.y) high = point;
    }
    const first = column.indexOf(low) <= column.indexOf(high) ? low : high;
    kept.push(first);
    if (high !== low) kept.push(first === low ? high : low);
    column = [];
  };
  for (const point of points) {
    const previous = column[0];
    if (previous !== undefined && Math.floor(previous.x) !== Math.floor(point.x)) flush();
    column.push(point);
  }
  flush();
  return kept;
}

/** An SVG path through `points`; `step` holds each value until the next sample instead of sloping. */
export function linePath(points: readonly ChartPoint[], step: boolean): string {
  return points
    .map((point, index) => {
      if (index === 0) return `M${round(point.x)} ${round(point.y)}`;
      return step ? `H${round(point.x)}V${round(point.y)}` : `L${round(point.x)} ${round(point.y)}`;
    })
    .join('');
}

const PATH_DIGITS = 10;
const round = (value: number): number => Math.round(value * PATH_DIGITS) / PATH_DIGITS;

/** Ranges up to this many minutes draw steps: a few samples read as the steps they are. */
export const STEP_RANGE_MINUTES = 30;

export function drawsSteps(rangeMinutes: number | null): boolean {
  return rangeMinutes !== null && rangeMinutes <= STEP_RANGE_MINUTES;
}

/** Each layer's top at every sample, bottom layer first: the running sum of the layers' values; a
 *  sample missing in any layer is missing in the stack. */
export function stackTops(
  layers: readonly (readonly (number | null)[])[],
  count: number,
): (number | null)[][] {
  const tops: (number | null)[][] = [];
  const sum: (number | null)[] = Array.from({ length: count }, () => 0);
  for (const layer of layers) {
    for (let i = 0; i < count; i++) {
      const value = layer[i] ?? null;
      const below = sum[i] ?? null;
      sum[i] = value === null || below === null ? null : below + value;
    }
    tops.push([...sum]);
  }
  return tops;
}

/** The sample nearest `tick`, which the hover readout snaps to; -1 without samples. */
export function nearestSample(ticks: readonly number[], tick: number): number {
  let best = -1;
  for (const [index, at] of ticks.entries()) {
    const gap = Math.abs(at - tick);
    if (gap < bestGap) {
      best = index;
      bestGap = gap;
    }
  }
  return best;
}

  let bestGap = Number.POSITIVE_INFINITY;
/** The value span a sparkline scales to: its own lowest and highest value, widened about their middle
 *  to at least `minSpan`, so a flat line stays flat instead of filling the box with noise. */
export function sparkSpan(values: readonly (number | null)[], minSpan: number): { min: number; max: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value === null) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (min > max) return { min: 0, max: minSpan };
  const widen = Math.max(0, minSpan - (max - min)) / 2;
  return { min: min - widen, max: max + widen };
}

/** Dash patterns of the other players' lines, in seat order; the own line is solid. */
export const LINE_DASHES = ['', '6 3', '2 3', '8 3 2 3', '10 4', '3 2 3 6', '1 3', '12 3 3 3'] as const;

/** Each series' dash pattern: the own line solid, the others down {@link LINE_DASHES} in order. A
 *  series keeps its pattern while another is hidden, so a line never changes its look. */
export function lineDashes(series: readonly { readonly own?: boolean }[]): string[] {
  let other = 0;
  return series.map((s) => (s.own === true ? '' : (LINE_DASHES[other++ % LINE_DASHES.length] ?? '')));
}

/** A series' values with every sample after `endTick` missing: a defeated player's line stops there
 *  instead of dropping to zero. */
export function valuesUntil(
  ticks: readonly number[],
  values: readonly (number | null)[],
  endTick: number | undefined,
): (number | null)[] {
  if (endTick === undefined) return [...values];
  return values.map((value, index) => ((ticks[index] ?? 0) > endTick ? null : value));
}

/** The index of the last sample a series has a value at; -1 for none. */
export function lastValueIndex(values: readonly (number | null)[]): number {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null && values[i] !== undefined) return i;
  return -1;
}

/**
 * Label positions at least `gap` apart inside `top`..`bottom`: the names at the lines' ends, which would
 * cover each other where lines run close. A label too near the one above moves down, and the ones pushed
 * past the bottom move back up; the labels keep the order of their wanted `ys`.
 */
export function spreadLabels(ys: readonly number[], gap: number, top: number, bottom: number): number[] {
  const order = ys.map((y, index) => ({ y, index })).sort((a, b) => a.y - b.y || a.index - b.index);
  let above = Number.NEGATIVE_INFINITY;
  const pushedDown = order.map((entry) => {
    above = Math.max(Math.min(Math.max(entry.y, top), bottom), above + gap);
    return above;
  });
  // Pushed past the bottom: shift the tail back up, keeping the gaps.
  let limit = bottom;
  const placed = pushedDown
    .reverse()
    .map((y) => {
      const at = Math.min(y, limit);
      limit = at - gap;
      return at;
    })
    .reverse();
  const result = ys.map(() => top);
  for (const [at, entry] of order.entries()) result[entry.index] = placed[at] ?? top;
  return result;
}
