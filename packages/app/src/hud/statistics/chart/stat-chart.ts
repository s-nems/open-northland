import { formatNumber } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  colourHex,
  element,
  setChildren,
  setColourVar,
  setHidden,
  setStyleVar,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { line, shape, text } from '@open-northland/ui/parts/svg';
import { formatSimMinutes } from '../../summary/model.js';
import {
  type Bucket,
  bucketAt,
  bucketDeltas,
  bucketMinutes,
  CHART_SERIES_LIMIT,
  type ChartKind,
  type ChartPoint,
  type ChartWindow,
  chartWindow,
  drawsSteps,
  gridLevels,
  labelStepMinutes,
  labelsLevel,
  lastValueIndex,
  lineDashes,
  linePath,
  nearestSample,
  plotRuns,
  spacedStepMinutes,
  sparkSpan,
  spreadLabels,
  stackTops,
  valuesUntil,
  xLabelTicks,
  type YScale,
  yScale,
} from './stat-chart-model.js';
import './stat-chart.css';

export interface StatChartSeries {
  readonly id: string;
  readonly label: string;
  /** One value per sample of the data's `ticks`; null is a missing sample, drawn as a gap. A bars
   *  chart takes a cumulative counter and draws its growth per bar. */
  readonly values: readonly (number | null)[];
  /** A player's line colour, 0xRRGGBB; absent draws in the surface's ink. */
  readonly colour?: number;
  /** The viewer's own line among players': solid, thicker, drawn on top. */
  readonly own?: boolean;
  /** Stack: a line over the layers instead of a layer, such as the homes' capacity. */
  readonly reference?: boolean;
  /** Held flat until the next sample whatever the range, as a capacity changes. */
  readonly step?: boolean;
  /** Bars: drawn down from the axis, in the problem tone. */
  readonly down?: boolean;
  /** A defeated player's last tick: the line stops there at a skull instead of dropping to zero. */
  readonly endTick?: number;
  /** The skull's tooltip at the line's end; the series' label without one. */
  readonly endLabel?: string;
  /** Left out of the plot, its scale and its readout, keeping its dash pattern for when it returns. */
  readonly hidden?: boolean;
  /** A line's dash pattern in place of the one its place among the players gives it. */
  readonly dash?: string;
  /** Stack: a reference line's tone, gains in the good colour and losses in the problem one, instead of
   *  the ink's dashes. Bars: up bars in the good colour for a gain. */
  readonly tone?: 'gain' | 'loss';
  /** Left out until the player presses its legend key, as a line on another scale than the rest. */
  readonly startsOff?: boolean;
}

export interface StatChartMarker {
  readonly tick: number;
  readonly kind: 'peace' | 'defeat';
  /** The marker's tooltip. */
  readonly label: string;
}

export interface StatChartData {
  /** The sample ticks, ascending; every series aligns with them. */
  readonly ticks: readonly number[];
  readonly series: readonly StatChartSeries[];
  readonly nowTick: number;
  /** Game minutes back from now; null is the whole game. */
  readonly rangeMinutes: number | null;
  readonly markers?: readonly StatChartMarker[];
}

export interface StatChartSpec {
  readonly kind: ChartKind;
  /** The chart's accessible name. */
  readonly label: string;
  /** Design px of the plot with its axes. */
  readonly width: number;
  readonly height: number;
  /** In-game parchment, or the result screen's dark surface. */
  readonly variant?: 'parchment' | 'dark';
  /** One row under the chart, or names at the lines' ends (the result screen, beside its table). A row of
   *  two or more keys switches each series on and off. */
  readonly legend?: 'row' | 'ends' | 'none';
  /** The series the player switched on (true) or off (false) at the legend, by id; absent keeps a series'
   *  own default. The owner keeps the map, so a chart drawn afresh at a new size keeps the choices. */
  readonly toggles?: Map<string, boolean>;
  /** The one sentence shown instead of axes while every value in the range is zero; absent, the chart
   *  draws its zero line. Before the first sample the chart draws its empty axes. */
  readonly flat?: string;
  /** A value as the axis and the readout write it; whole numbers by default. */
  readonly format?: (value: number) => string;
  /** Values are counts, so the y grid never takes a fractional step. Default true. */
  readonly integer?: boolean;
  /** The hover readout: rows by value, largest first, instead of in series order; `parts` adds columns
   *  that split each row's value, headed by their `labels`. */
  readonly readout?: {
    readonly byValue?: boolean;
    readonly parts?: {
      readonly labels: readonly string[];
      /** The parts of a series' value at a sample tick; null leaves the row's part cells empty. */
      readonly of: (seriesId: string, tick: number) => readonly number[] | null;
    };
  };
}

export interface StatChart {
  readonly element: HTMLElement;
  update(data: StatChartData): void;
  /** Dim every line but this series' one, as hovering its legend entry does; null dims none. */
  focus(seriesId: string | null): void;
  dispose(): void;
}

/** Design px of the y labels' margin, the x labels' band and the room above the plot for markers. */
const Y_LABEL_MARGIN = 28;
const X_LABEL_BAND = 16;
const TOP_ROOM = 8;
const RIGHT_ROOM = 6;
/** The result screen's room for the names at the lines' ends. */
const END_LABEL_ROOM = 124;
const X_LABEL_BASELINE = 12;
/** Design px from an end of the x axis within which a label aligns to that end. */
const X_LABEL_EDGE = 14;
/** Design px between two x labels' anchors at the least, room for a time and a gap. */
const X_LABEL_MIN_GAP = 40;
const Y_LABEL_NUDGE = 4;
const Y_LABEL_GAP = 4;
/** Design px between the centres of two names at the lines' ends. */
const END_LABEL_GAP = 13;
/** A bar's share of its slot; the rest is the gap between bars. */
const BAR_FILL = 0.72;
/** Below this many px a bar keeps no gap. */
const MIN_BAR_GAP_PX = 3;
/** Design px of the widest bar, so a range of few bars draws posts, not blocks. */
const MAX_BAR_W = 16;
/** Design px of a name set beside the skull at a line's end, and the room it needs before the plot's
 *  right edge to stand there instead of among the other names. */
const AT_END_LABEL_W = 110;

const formatWhole = (value: number): string => formatNumber(value);
/** Between the two times of a bar's span. */
const TIME_SPAN_DASH = '\u2013';

export function createStatChart(spec: StatChartSpec): StatChart {
  const format = spec.format ?? formatWhole;
  const legendMode = spec.legend ?? 'row';
  const root = element('figure', `on-chart on-chart--${spec.variant ?? 'parchment'} on-chart--${spec.kind}`);
  root.setAttribute('aria-label', spec.label);
  const plotBox = element('div', 'on-chart__plot');
  const svg = shape('svg', {
    viewBox: `0 0 ${spec.width} ${spec.height}`,
    width: spec.width,
    height: spec.height,
    class: 'on-chart__svg',
    'aria-hidden': 'true',
  });
  const overlay = element('div', 'on-chart__overlay');
  const cursor = element('div', 'on-chart__cursor');
  const readout = element('div', 'on-chart__readout');
  readout.setAttribute('role', 'status');
  overlay.append(cursor, readout);
  plotBox.append(svg, overlay);
  plotBox.tabIndex = 0;
  plotBox.setAttribute('role', 'img');
  plotBox.setAttribute('aria-label', spec.label);
  setStyleVar(plotBox, '--chart-w', `${spec.width}px`);
  setStyleVar(plotBox, '--chart-h', `${spec.height}px`);
  const empty = element('p', 'on-chart__empty');
  const legend = element('ul', 'on-chart__legend');
  root.append(plotBox, empty, legend);

  const left = Y_LABEL_MARGIN;
  const right = spec.width - (legendMode === 'ends' ? END_LABEL_ROOM : RIGHT_ROOM);
  const top = TOP_ROOM;
  const bottom = spec.height - X_LABEL_BAND;

  let data: StatChartData | null = null;
  let window: ChartWindow = { fromTick: 0, toTick: 0 };
  let scale: YScale = yScale(0);
  /** Every value is zero: the axis keeps its zero line alone instead of a scale up to one. */
  let flat = true;
  let buckets: readonly Bucket[][] = [];
  /** The sample (or bar) the readout shows; -1 hides it. */
  let hovered = -1;
  /** The series a legend entry is hovered on, which dims the rest. */
  let focusSeries: string | null = null;
  const toggles = spec.toggles ?? new Map<string, boolean>();
  /** The series the legend lists, and those of them switched on, which the plot draws. */
  let listed: readonly StatChartSeries[] = [];
  let drawn: readonly StatChartSeries[] = [];
  /** Each stack layer's place among the listed layers, by id: its colour, whichever are switched off. */
  let layerIndex = new Map<string, number>();
  const swatchClass = (series: StatChartSeries): string =>
    keySwatchClass(spec.kind, series, layerIndex.get(series.id) ?? 0);
  const toggled = (): boolean => legendMode === 'row' && listed.length > 1;
  const switchedOn = (series: StatChartSeries): boolean =>
    !toggled() || (toggles.get(series.id) ?? series.startsOff !== true);

  const xOf = (tick: number): number => {
    const span = Math.max(1, window.toTick - window.fromTick);
    return left + ((tick - window.fromTick) / span) * (right - left);
  };
  const tickOfX = (x: number): number =>
    window.fromTick + ((x - left) / Math.max(1, right - left)) * (window.toTick - window.fromTick);
  /** Bars go up from the axis, or both ways about a middle axis when a series points down. */
  const twoWay = (): boolean => spec.kind === 'bars' && (data?.series.some((s) => s.down === true) ?? false);
  const axisY = (): number => (twoWay() ? (top + bottom) / 2 : bottom);
  const yOf = (value: number): number => {
    const height = twoWay() ? (bottom - top) / 2 : bottom - top;
    return axisY() - (value / Math.max(scale.max, Number.MIN_VALUE)) * height;
  };

  /** Each series' dash, by id, counted over the hidden ones too. */
  let dashes = new Map<string, string>();
  const dashOf = (series: StatChartSeries): string =>
    spec.kind === 'line' ? (series.dash ?? dashes.get(series.id) ?? '') : '';

  const shownSeries = (every: readonly StatChartSeries[]): StatChartSeries[] => {
    const limit = CHART_SERIES_LIMIT[spec.kind];
    const all = every.filter((s) => s.hidden !== true);
    if (spec.kind !== 'stack') return all.slice(0, limit);
    const layers = all.filter((s) => s.reference !== true).slice(0, limit);
    return [...layers, ...all.filter((s) => s.reference === true)];
  };

  const peakOf = (series: readonly StatChartSeries[], next: StatChartData): number => {
    if (spec.kind === 'bars') {
      let peak = 0;
      for (const bars of buckets) for (const bar of bars) peak = Math.max(peak, bar.value ?? 0);
      return peak;
    }
    if (spec.kind === 'stack') {
      const layers = series.filter((s) => s.reference !== true);
      const tops = stackTops(
        layers.map((s) => s.values),
        next.ticks.length,
      );
      let peak = 0;
      for (const value of tops.at(-1) ?? []) peak = Math.max(peak, value ?? 0);
      for (const reference of series.filter((s) => s.reference === true)) {
        for (const value of reference.values) peak = Math.max(peak, value ?? 0);
      }
      return peak;
    }
    let peak = 0;
    for (const s of series) {
      for (const value of valuesUntil(next.ticks, s.values, s.endTick)) peak = Math.max(peak, value ?? 0);
    }
    return peak;
  };

  const drawAxes = (): SVGElement => {
    const group = shape('g', { class: 'on-chart__axes' });
    for (const value of flat ? [] : gridLevels(scale, twoWay(), spec.integer ?? true)) {
      const levels = twoWay() ? [value, -value] : [value];
      for (const level of levels) {
        const y = yOf(level);
        group.append(line({ x: left, y }, { x: right, y }, 'on-chart__grid'));
        if (!labelsLevel(value, scale, spec.height)) continue;
        group.append(
          text(
            { x: left - Y_LABEL_GAP, y: y + Y_LABEL_NUDGE },
            format(Math.abs(level)),
            'on-chart__ylabel',
            'end',
          ),
        );
      }
    }
    const base = axisY();
    group.append(line({ x: left, y: base }, { x: right, y: base }, 'on-chart__axis'));
    group.append(
      text({ x: left - Y_LABEL_GAP, y: base + Y_LABEL_NUDGE }, format(0), 'on-chart__ylabel', 'end'),
    );
    const stepMinutes = spacedStepMinutes(
      labelStepMinutes(data?.rangeMinutes ?? null, window),
      window,
      right - left,
      X_LABEL_MIN_GAP,
    );
    for (const tick of xLabelTicks(window, stepMinutes)) {
      const x = xOf(tick);
      // A label at either end of the axis keeps inside the plot instead of running into the y labels.
      const anchor = x - left < X_LABEL_EDGE ? 'start' : right - x < X_LABEL_EDGE ? 'end' : 'middle';
      group.append(line({ x, y: bottom }, { x, y: bottom + Y_LABEL_NUDGE }, 'on-chart__tickmark'));
      group.append(
        text({ x, y: bottom + X_LABEL_BASELINE }, formatSimMinutes(tick), 'on-chart__xlabel', anchor),
      );
    }
    return group;
  };

  const seriesClass = (series: StatChartSeries): string => {
    const dimmed = focusSeries !== null && focusSeries !== series.id;
    return `on-chart__series${dimmed ? ' on-chart__series--dim' : ''}`;
  };

  const runsOf = (next: StatChartData, values: readonly (number | null)[]): ChartPoint[][] =>
    plotRuns(next.ticks, values, window, xOf, yOf, right - left);

  const drawLines = (next: StatChartData, series: readonly StatChartSeries[]): SVGElement[] => {
    const steps = drawsSteps(next.rangeMinutes);
    const drawn = series.map((s) => {
      const runs = runsOf(next, valuesUntil(next.ticks, s.values, s.endTick));
      const dash = dashOf(s);
      const group = shape('g', { class: seriesClass(s), 'data-series': s.id });
      if (s.colour !== undefined) group.setAttribute('style', `--series: ${colourHex(s.colour)}`);
      for (const run of runs) {
        group.append(
          shape('path', {
            d: linePath(run, steps || s.step === true),
            class: `on-chart__line${s.own === true ? ' on-chart__line--own' : ''}`,
            ...(dash === '' ? {} : { 'stroke-dasharray': dash }),
          }),
        );
      }
      return { own: s.own === true, group };
    });
    // The own line is drawn last, so it lies on top.
    return [...drawn.filter((d) => !d.own), ...drawn.filter((d) => d.own)].map((d) => d.group);
  };

  const drawStack = (next: StatChartData, series: readonly StatChartSeries[]): SVGElement[] => {
    const layers = series.filter((s) => s.reference !== true);
    const tops = stackTops(
      layers.map((s) => s.values),
      next.ticks.length,
    );
    const steps = drawsSteps(next.rangeMinutes);
    const shapes: SVGElement[] = [];
    let below: readonly (number | null)[] = next.ticks.map(() => 0);
    for (const [index, layer] of layers.entries()) {
      const upper = tops[index] ?? [];
      const group = shape('g', {
        class: `${seriesClass(layer)} on-chart__layer on-chart__layer--${layerIndex.get(layer.id) ?? index}`,
        'data-series': layer.id,
      });
      for (const run of bandRuns(next.ticks, upper, below, window)) {
        const roof = run.map((i) => ({ x: xOf(next.ticks[i] ?? 0), y: yOf(upper[i] ?? 0) }));
        const floor = run.map((i) => ({ x: xOf(next.ticks[i] ?? 0), y: yOf(below[i] ?? 0) }));
        const edge = linePath(roof, steps);
        group.append(shape('path', { d: `${edge}${returnPath(floor, steps)}Z`, class: 'on-chart__area' }));
        group.append(shape('path', { d: edge, class: 'on-chart__edge' }));
      }
      shapes.push(group);
      below = upper;
    }
    for (const reference of series.filter((s) => s.reference === true)) {
      const tone = reference.tone === undefined ? '' : ` on-chart__reference--${reference.tone}`;
      const group = shape('g', {
        class: `${seriesClass(reference)} on-chart__reference${tone}`,
        'data-series': reference.id,
      });
      for (const run of runsOf(next, reference.values)) {
        group.append(
          shape('path', { d: linePath(run, steps || reference.step === true), class: 'on-chart__line' }),
        );
      }
      shapes.push(group);
    }
    return shapes;
  };

  const drawBars = (series: readonly StatChartSeries[]): SVGElement[] =>
    series.map((s, index) => {
      const tone =
        s.down === true ? ' on-chart__bars--down' : s.tone === 'gain' ? ' on-chart__bars--gain' : '';
      const group = shape('g', { class: `${seriesClass(s)} on-chart__bars${tone}` });
      for (const bar of buckets[index] ?? []) {
        if (bar.value === null || bar.value === 0) continue;
        const x0 = xOf(bar.fromTick);
        const x1 = xOf(bar.toTick);
        const slot = x1 - x0;
        const width = Math.min(MAX_BAR_W, slot > MIN_BAR_GAP_PX / (1 - BAR_FILL) ? slot * BAR_FILL : slot);
        const edge = yOf(s.down === true ? -bar.value : bar.value);
        const base = axisY();
        group.append(
          shape('rect', {
            x: x0 + (slot - width) / 2,
            y: Math.min(edge, base),
            width,
            height: Math.abs(base - edge),
            class: 'on-chart__bar',
          }),
        );
      }
      return group;
    });

  /** The marks over the plot by what each stands for, kept across draws so a mark under the cursor keeps
   *  its tooltip. */
  let marks = new Map<string, HTMLElement>();

  const markerNodes = (next: StatChartData, series: readonly StatChartSeries[]): HTMLElement[] => {
    const nodes: HTMLElement[] = [];
    const kept = new Map<string, HTMLElement>();
    const mark = (key: string, className: string, glyph: string, tip: string): HTMLElement => {
      const node = marks.get(key) ?? element('span', className, glyph);
      kept.set(key, node);
      setTip(node, tip);
      nodes.push(node);
      return node;
    };
    const place = (node: HTMLElement, x: number, y: number): void => {
      setStyleVar(node, '--x', `${(x / spec.width) * 100}%`);
      setStyleVar(node, '--y', `${(y / spec.height) * 100}%`);
    };
    for (const marker of next.markers ?? []) {
      if (marker.tick < window.fromTick || marker.tick > window.toTick) continue;
      const node = mark(
        `${marker.kind}:${marker.tick}`,
        `on-chart__marker on-chart__marker--${marker.kind}`,
        marker.kind === 'peace' ? GLYPH.peace : GLYPH.skull,
        marker.label,
      );
      place(node, xOf(marker.tick), top);
    }
    for (const s of series) {
      if (s.endTick === undefined || s.endTick < window.fromTick || s.endTick > window.toTick) continue;
      const at = lastSampleAtOrBefore(next.ticks, s.endTick);
      const value = at < 0 ? null : (s.values[at] ?? null);
      if (value === null) continue;
      const node = mark(`end:${s.id}`, 'on-chart__end', GLYPH.skull, s.endLabel ?? s.label);
      place(node, xOf(next.ticks[at] ?? s.endTick), yOf(value));
    }
    marks = kept;
    if (legendMode === 'ends') {
      const all = series.flatMap((s) => {
        const values = valuesUntil(next.ticks, s.values, s.endTick);
        const at = lastValueIndex(values);
        return at < 0 ? [] : [{ s, x: xOf(next.ticks[at] ?? 0), y: yOf(values[at] ?? 0) }];
      });
      // A line that ends well inside the plot names its player beside the skull at its end.
      const atEnd = (end: (typeof all)[number]): boolean =>
        end.s.endTick !== undefined && end.x + AT_END_LABEL_W < right;
      for (const end of all.filter(atEnd)) {
        const node = element('span', 'on-chart__end-label on-chart__end-label--at');
        node.dataset.series = end.s.id;
        write(node, end.s.label);
        if (end.s.colour !== undefined) setColourVar(node, '--series', end.s.colour);
        place(node, end.x, end.y);
        nodes.push(node);
      }
      const ends = all.filter((end) => !atEnd(end));
      const ys = spreadLabels(
        ends.map((end) => end.y),
        END_LABEL_GAP,
        top,
        bottom,
      );
      for (const [index, { s }] of ends.entries()) {
        const node = element('span', 'on-chart__end-label');
        node.dataset.series = s.id;
        write(node, s.label);
        if (s.colour !== undefined) setColourVar(node, '--series', s.colour);
        place(node, right, ys[index] ?? top);
        nodes.push(node);
      }
    }
    return nodes;
  };

  const markerLines = (next: StatChartData): SVGElement[] =>
    (next.markers ?? [])
      .filter((marker) => marker.tick >= window.fromTick && marker.tick <= window.toTick)
      .map((marker) =>
        line({ x: xOf(marker.tick), y: top }, { x: xOf(marker.tick), y: bottom }, 'on-chart__marker-line'),
      );

  /** Switch a series on or off from its legend key; the last series drawn stays on. */
  const toggle = (series: StatChartSeries): void => {
    const on = switchedOn(series);
    if (on && drawn.length <= 1) return;
    toggles.set(series.id, !on);
    if (data !== null) draw(data);
  };

  /** The legend's keys, by series id, kept while the listed series stay the same, so a pressed key keeps
   *  its focus through the redraw its press makes. */
  let keys = new Map<string, { readonly key: HTMLButtonElement; readonly swatch: HTMLElement }>();
  let keysOf = '';

  const drawLegend = (): void => {
    setHidden(legend, !toggled());
    if (legendMode !== 'row') return;
    const order = legendOrder(spec.kind, listed, (s) => s);
    const ids = order.map((s) => s.id).join('\n');
    if (ids !== keysOf) {
      keysOf = ids;
      keys = new Map();
      setChildren(
        legend,
        order.map((s) => {
          const item = element('li', '');
          const key = button('on-chart__key');
          const swatch = element('span', '');
          const name = element('span', '');
          key.append(swatch, name);
          key.addEventListener('click', () => {
            const current = listed.find((other) => other.id === s.id);
            if (current !== undefined) toggle(current);
          });
          key.addEventListener('pointerenter', () => {
            const current = listed.find((other) => other.id === s.id);
            setFocusSeries(current !== undefined && switchedOn(current) ? s.id : null);
          });
          key.addEventListener('pointerleave', () => setFocusSeries(null));
          keys.set(s.id, { key, swatch });
          item.append(key);
          return item;
        }),
      );
    }
    for (const s of order) {
      const held = keys.get(s.id);
      if (held === undefined) continue;
      held.key.setAttribute('aria-pressed', String(switchedOn(s)));
      held.swatch.className = `on-chart__swatch${swatchClass(s)}`;
      if (dashOf(s) !== '') held.swatch.dataset.dashed = 'true';
      else delete held.swatch.dataset.dashed;
      if (s.colour !== undefined) setColourVar(held.swatch, '--series', s.colour);
      const name = held.key.lastElementChild;
      if (name instanceof HTMLElement) write(name, s.label);
    }
  };

  const setFocusSeries = (id: string | null): void => {
    if (focusSeries === id) return;
    focusSeries = id;
    for (const group of svg.querySelectorAll<SVGElement>('.on-chart__series')) {
      const series = group.getAttribute('data-series');
      group.classList.toggle('on-chart__series--dim', id !== null && series !== null && series !== id);
    }
    for (const label of overlay.querySelectorAll<HTMLElement>('.on-chart__end-label')) {
      label.classList.toggle('on-chart__end-label--dim', id !== null && label.dataset.series !== id);
    }
  };

  /** The readout's positions: the samples, or for bars the bars of the first series. */
  const stops = (): readonly { tick: number; x: number }[] => {
    if (data === null) return [];
    if (spec.kind === 'bars') {
      return (buckets[0] ?? []).map((bar) => ({
        tick: bar.toTick,
        x: (xOf(bar.fromTick) + xOf(bar.toTick)) / 2,
      }));
    }
    return data.ticks
      .filter((tick) => tick >= window.fromTick && tick <= window.toTick)
      .map((tick) => ({ tick, x: xOf(tick) }));
  };

  const showReadout = (): void => {
    const all = stops();
    const stop = all[hovered];
    if (data === null || stop === undefined) {
      setHidden(cursor, true);
      setHidden(readout, true);
      return;
    }
    setHidden(cursor, false);
    setHidden(readout, false);
    const share = `${(stop.x / spec.width) * 100}%`;
    setStyleVar(cursor, '--x', share);
    setStyleVar(readout, '--x', share);
    readout.classList.toggle('on-chart__readout--left', stop.x > (left + right) / 2);
    const time = element('b', '');
    // A bar counts a span of time: the readout names its start and end, as the axis does.
    const bar = spec.kind === 'bars' ? buckets[0]?.[hovered] : undefined;
    write(
      time,
      bar === undefined
        ? formatSimMinutes(stop.tick)
        : `${formatSimMinutes(bar.fromTick)}${TIME_SPAN_DASH}${formatSimMinutes(bar.toTick)}`,
    );
    const parts = spec.readout?.parts;
    const head = element('span', 'on-chart__readout-row on-chart__readout-head');
    head.append(time);
    if (parts !== undefined) {
      head.append(
        element('span', ''),
        ...parts.labels.map((label) => readoutCell(label, 'on-chart__readout-part')),
      );
    }
    const rows: HTMLElement[] = [head];
    const index = data.ticks.indexOf(stop.tick);
    const entries = drawn.map((s, seriesIndex) => {
      const value =
        spec.kind === 'bars'
          ? (buckets[seriesIndex]?.[hovered]?.value ?? null)
          : (valuesUntil(data?.ticks ?? [], s.values, s.endTick)[index] ?? null);
      return { s, value };
    });
    if (spec.readout?.byValue === true) entries.sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
    else if (spec.kind === 'stack')
      entries.splice(0, entries.length, ...legendOrder('stack', entries, (e) => e.s));
    for (const { s, value } of entries) {
      const row = element('span', 'on-chart__readout-row');
      const swatch = element('i', `on-chart__swatch${swatchClass(s)}`);
      if (s.colour !== undefined) setColourVar(swatch, '--series', s.colour);
      if (dashOf(s) !== '') swatch.dataset.dashed = 'true';
      const label = element('span', 'on-chart__readout-name');
      write(label, s.label);
      row.append(swatch, label, readoutCell(value === null ? '-' : format(value), 'on-chart__readout-value'));
      if (parts !== undefined) {
        const split = value === null ? null : parts.of(s.id, stop.tick);
        for (const [at] of parts.labels.entries()) {
          const part = split?.[at];
          row.append(readoutCell(part === undefined ? '' : format(part), 'on-chart__readout-part'));
        }
      }
      rows.push(row);
    }
    readout.classList.toggle('on-chart__readout--parts', parts !== undefined);
    if (parts !== undefined) setStyleVar(readout, '--readout-parts', String(parts.labels.length));
    setChildren(readout, rows);
  };

  const hoverAt = (clientX: number): void => {
    const box = svg.getBoundingClientRect();
    if (box.width <= 0) return;
    const x = ((clientX - box.left) / box.width) * spec.width;
    const tick = tickOfX(x);
    hovered =
      spec.kind === 'bars'
        ? bucketAt(buckets[0] ?? [], tick)
        : nearestSample(
            stops().map((stop) => stop.tick),
            tick,
          );
    showReadout();
  };
  plotBox.addEventListener('pointermove', (event) => hoverAt(event.clientX));
  plotBox.addEventListener('pointerleave', () => {
    if (document.activeElement === plotBox) return;
    hovered = -1;
    showReadout();
  });
  plotBox.addEventListener('blur', () => {
    hovered = -1;
    showReadout();
  });
  plotBox.addEventListener('keydown', (event) => {
    const count = stops().length;
    if (count === 0) return;
    let next = hovered;
    if (event.key === 'ArrowLeft') next = hovered < 0 ? count - 1 : Math.max(0, hovered - 1);
    else if (event.key === 'ArrowRight') next = hovered < 0 ? count - 1 : Math.min(count - 1, hovered + 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    else return;
    event.preventDefault();
    event.stopPropagation();
    hovered = next;
    showReadout();
  });

  const draw = (next: StatChartData): void => {
    data = next;
    dashes = new Map(lineDashes(next.series).map((dash, index) => [next.series[index]?.id ?? '', dash]));
    window = chartWindow(next.nowTick, next.rangeMinutes);
    listed = shownSeries(next.series);
    drawn = listed.filter(switchedOn);
    layerIndex = new Map(listed.filter((s) => s.reference !== true).map((s, index) => [s.id, index]));
    const series = drawn;
    const hasSample = next.ticks.some((tick) => tick >= window.fromTick && tick <= window.toTick);
    const minutes = bucketMinutes(next.rangeMinutes, window);
    buckets =
      spec.kind === 'bars' && hasSample
        ? series.map((s) => bucketDeltas(next.ticks, s.values, window, minutes))
        : [];
    const peak = hasSample ? peakOf(series, next) : 0;
    flat = peak === 0;
    const sentence = hasSample && flat ? (spec.flat ?? null) : null;
    setHidden(plotBox, sentence !== null);
    setHidden(empty, sentence === null);
    if (sentence !== null) {
      write(empty, sentence);
      // A series switched off may hold what the range lacks: its key stays, to switch it back on.
      drawLegend();
      setHidden(legend, drawn.length === listed.length);
      hovered = -1;
      return;
    }
    scale = yScale(peak, spec.integer ?? true);
    const body =
      spec.kind === 'line'
        ? drawLines(next, series)
        : spec.kind === 'stack'
          ? drawStack(next, series)
          : drawBars(series);
    svg.replaceChildren(drawAxes(), ...markerLines(next), ...body);
    setChildren(overlay, [cursor, readout, ...markerNodes(next, series)]);
    drawLegend();
    if (hovered >= stops().length) hovered = stops().length - 1;
    showReadout();
    const focused = focusSeries;
    focusSeries = null;
    setFocusSeries(focused);
  };

  return {
    element: root,
    update: draw,
    focus: setFocusSeries,
    dispose: () => root.remove(),
  };
}

function readoutCell(text: string, className: string): HTMLElement {
  const cell = element('span', className);
  write(cell, text);
  return cell;
}

/** The order a legend and a readout list series in: a stack's layers from the top one down, as they lie,
 *  its lines after them; any other chart as given. */
function legendOrder<T>(kind: ChartKind, items: readonly T[], seriesOf: (item: T) => StatChartSeries): T[] {
  if (kind !== 'stack') return [...items];
  const layers = items.filter((item) => seriesOf(item).reference !== true);
  return [...layers.reverse(), ...items.filter((item) => seriesOf(item).reference === true)];
}

function keySwatchClass(kind: ChartKind, series: StatChartSeries, index: number): string {
  if (kind === 'stack') {
    if (series.reference !== true) return ` on-chart__swatch--layer-${index}`;
    return ` on-chart__swatch--reference${series.tone === undefined ? '' : ` on-chart__swatch--${series.tone}`}`;
  }
  if (kind === 'bars') {
    if (series.down === true) return ' on-chart__swatch--down';
    return series.tone === 'gain'
      ? ' on-chart__swatch--up on-chart__swatch--gain-bar'
      : ' on-chart__swatch--up';
  }
  return series.colour === undefined ? '' : ' on-chart__swatch--player';
}

/** The sample indices inside `window` where a band has both its edges, split at every gap. */
function bandRuns(
  ticks: readonly number[],
  upper: readonly (number | null)[],
  lower: readonly (number | null)[],
  window: ChartWindow,
): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  for (const [index, tick] of ticks.entries()) {
    if (tick < window.fromTick || tick > window.toTick) continue;
    if ((upper[index] ?? null) === null || (lower[index] ?? null) === null) {
      if (run.length > 0) runs.push(run);
      run = [];
    } else run.push(index);
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

/** The path back along a band's floor, right to left, mirroring how `linePath` drew its roof: a step
 *  floor holds each value to the next sample, so going back it rises or falls before it runs flat. */
function returnPath(floor: readonly ChartPoint[], step: boolean): string {
  const back = [...floor].reverse();
  return back
    .map((point, index) => {
      if (index === 0) return `L${point.x} ${point.y}`;
      return step ? `V${point.y}H${point.x}` : `L${point.x} ${point.y}`;
    })
    .join('');
}

function lastSampleAtOrBefore(ticks: readonly number[], tick: number): number {
  let found = -1;
  for (const [index, at] of ticks.entries()) if (at <= tick) found = index;
  return found;
}

export interface SparklineSpec {
  /** The least value span the line is scaled to, so small wobbles stay small. */
  readonly minSpan: number;
}

export interface Sparkline {
  readonly element: HTMLElement;
  update(values: readonly (number | null)[]): void;
}

/** Design px of a sparkline: a table cell's trend. */
const SPARK_W = 64;
const SPARK_H = 18;
const SPARK_PAD = 2;

/** A trend line in a table cell, on its own scale, without axes. */
export function createSparkline(spec: SparklineSpec): Sparkline {
  const root = element('span', 'on-spark');
  const svg = shape('svg', {
    viewBox: `0 0 ${SPARK_W} ${SPARK_H}`,
    width: SPARK_W,
    height: SPARK_H,
    'aria-hidden': 'true',
  });
  const path = shape('path', { class: 'on-spark__line' });
  svg.append(path);
  root.append(svg);
  let shown = '';
  return {
    element: root,
    update(values) {
      const { min, max } = sparkSpan(values, spec.minSpan);
      const count = values.length;
      const xOf = (index: number): number =>
        count <= 1 ? SPARK_W - SPARK_PAD : SPARK_PAD + (index / (count - 1)) * (SPARK_W - 2 * SPARK_PAD);
      const yOf = (value: number): number =>
        SPARK_H -
        SPARK_PAD -
        ((value - min) / Math.max(max - min, Number.MIN_VALUE)) * (SPARK_H - 2 * SPARK_PAD);
      const runs: ChartPoint[][] = [];
      let run: ChartPoint[] = [];
      for (const [index, value] of values.entries()) {
        if (value === null) {
          if (run.length > 0) runs.push(run);
          run = [];
        } else run.push({ x: xOf(index), y: yOf(value) });
      }
      if (run.length > 0) runs.push(run);
      const d = runs.map((points) => linePath(points, false)).join('');
      if (d === shown) return;
      shown = d;
      path.setAttribute('d', d);
    },
  };
}
