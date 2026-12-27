import { formatMessage, messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import type { MatchOutcome, MatchRank } from '@open-northland/sim';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { createSegmented } from '@open-northland/ui/parts/segmented';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import type { MatchSummary, MatchSummarySource, ShownResult } from '../../dom/match-result.js';
import { formatSimMinutes } from '../../summary/model.js';
import type { StatChartData, StatChartSeries } from '../chart/stat-chart.js';
import { lineDashes } from '../chart/stat-chart-model.js';
import { createFittedChart, type FittedChart } from '../fitted-chart.js';
import { readSeatStatistics, type SeatStatistics, type StatisticsHost } from '../reads.js';
import type { DefeatLog } from './defeats.js';
import { summaryLayout } from './layout.js';
import {
  alignedValues,
  DEFAULT_RESULT_METRIC,
  defeatEndTick,
  mergedTicks,
  metricEndTick,
  metricSamples,
  POINTS_PARTS,
  RESULT_METRICS,
  type ResultMetric,
  type ResultSeat,
  resultRows,
} from './model.js';
import { saveSummarySnapshot } from './snapshot/save.js';
import { createResultTable, type ResultLine } from './table.js';
import './result.css';

/** Above the result window's backdrop. */
const RESULT_TIP_Z_INDEX = 2501;
/** Ms the snapshot's confirmation stays beside its button. */
const SAVED_NOTE_MS = 4000;
/** Samples a line needs. */
const CHART_MIN_SAMPLES = 2;

/** What the summary reads the finished match through. */
export interface ResultSummaryDeps {
  readonly host: StatisticsHost;
  /** The seats that played the match. */
  readonly seats: () => readonly number[];
  /** Whether every seat's figures may show; until then a seat sees only its own beside the ranking. */
  readonly matchOver: () => boolean;
  /** A local spectator, who plays no seat and sees every seat's figures at any time. */
  readonly observer?: boolean;
  /** The seat whose line is drawn as the viewer's own; null for a spectator. */
  readonly viewerSeat: () => number | null;
  /** A seat's people now. */
  readonly livePopulation?: (seat: number) => number;
  /** The viewer watches that seat instead of playing it. */
  readonly watching?: () => boolean;
  readonly tick: () => number;
  readonly outcome: (seat: number) => MatchOutcome;
  /** The match ended outside its world, so a seat without a verdict plays no longer. */
  readonly ended?: () => boolean;
  readonly ranking: () => readonly MatchRank[];
  readonly defeats: DefeatLog;
  /** A seat's name and colour (0xRRGGBB) as the HUD gives them. */
  readonly seatName: (seat: number) => string;
  readonly seatColour: (seat: number) => number;
  /** The tick the lobby peace ended at; null without one. */
  readonly peaceEnd: () => number | null;
  /** The map's name in the player's language; null when the map has none. */
  readonly mapName: string | null;
}

interface Loaded {
  readonly seats: readonly ResultSeat[];
  readonly lines: ResultLine[];
}

/** The seats' statistics as they stood at `tick`. */
interface MatchRead {
  readonly tick: number;
  readonly stats: Promise<readonly SeatStatistics[]>;
}

/** The post-match summary: every player's line over the game and one table of their figures. While others
 *  still play, a seat's own line alone, and nothing for a viewer without one, except a local spectator, who
 *  sees every seat's. */
export interface ResultSummary {
  /** Reads the figures each time the result window opens, unless they are kept. */
  readonly source: MatchSummarySource;
  /** Reads the figures of a match that ended for good, at `tick` of its world, for every window to come: the
   *  world may be gone by then. */
  keep(tick: number): void;
}

export function createResultSummary(deps: ResultSummaryDeps): ResultSummary {
  let kept: MatchRead | null = null;
  const matchOver = (): boolean => deps.observer === true || deps.matchOver();
  const shownSeats = (over: boolean): readonly number[] => {
    const viewer = deps.viewerSeat();
    return deps.seats().filter((seat) => over || seat === viewer);
  };
  const read = (seats: readonly number[], over: boolean, tick: number): MatchRead => {
    const reader = { seat: deps.viewerSeat(), matchOver: over };
    const stats = Promise.all(
      seats.map((seat) => readSeatStatistics(deps.host, reader, seat, null, tick)),
    ).then((all) => all.filter((entry): entry is SeatStatistics => entry !== null));
    return { tick, stats };
  };
  return {
    source({ shown, surface }) {
      const over = matchOver();
      const seats = shownSeats(over);
      if (seats.length === 0) return null;
      return mountResultSummary(
        deps,
        seats.length,
        kept ?? read(seats, over, deps.tick()),
        !over,
        shown,
        surface,
      );
    },
    keep(tick) {
      // The relay says the end again to a player whose link comes back.
      if (kept !== null) return;
      const over = matchOver();
      const now = read(shownSeats(over), over, tick);
      kept = now;
      now.stats.catch(() => {
        kept = null;
      });
    },
  };
}

/** The place of the statistics of a match there are none of: one line that says so. */
export function noStatistics(mapName: () => string | null): MatchSummary {
  const line = element('p', 'on-result-summary__status');
  line.textContent = messages().hud.matchSummary.none;
  const root = element('div', 'on-result-summary');
  root.append(line);
  return {
    get caption() {
      return mapName();
    },
    element: root,
    actions: [],
    withRanking: false,
    fit: () => undefined,
    refresh: () => undefined,
    dispose: () => undefined,
  };
}

function mountResultSummary(
  deps: ResultSummaryDeps,
  seatCount: number,
  { tick: nowTick, stats: reading }: MatchRead,
  withRanking: boolean,
  result: () => ShownResult,
  surface: HTMLElement,
): MatchSummary {
  const copy = messages().hud.matchSummary;
  const viewer = deps.viewerSeat();
  const time = formatSimMinutes(nowTick);
  const caption =
    deps.mapName === null
      ? formatMessage(copy.captionTime, { time })
      : formatMessage(copy.caption, { map: deps.mapName, time });

  const root = element('div', 'on-result-summary');
  const chip = createTooltip({ zIndex: RESULT_TIP_Z_INDEX });
  const tips = attachTipLayer(surface, chip);
  let metric: ResultMetric = DEFAULT_RESULT_METRIC;
  const hidden = new Set<number>();
  let loaded: Loaded | null = null;
  /** Whether the match ran long enough for a line. */
  let charted = false;
  let chartSize = { width: 0, height: 0 };

  const bar = element('div', 'on-result-summary__bar');
  const metrics = createSegmented(RESULT_METRICS, copy.metricsLabel, (key) => {
    metric = key;
    showMetrics();
    remakeChart();
  });
  metrics.element.classList.add('on-segmented--auto', 'on-result-summary__metrics');
  bar.append(metrics.element);
  const showMetrics = (): void => {
    metrics.update(
      Object.fromEntries(
        RESULT_METRICS.map((key) => [key, { label: copy.metrics[key], tooltip: copy.metricTips[key] }]),
      ) as Record<ResultMetric, { label: string; tooltip: string }>,
      metric,
    );
  };
  showMetrics();

  const status = element('p', 'on-result-summary__status');
  status.setAttribute('role', 'status');
  write(status, copy.loading);
  const chartSlot = element('div', 'on-result-summary__chart');
  let chart: FittedChart | null = null;
  const table = createResultTable(
    (line) => {
      if (hidden.has(line.row.seat)) hidden.delete(line.row.seat);
      else hidden.add(line.row.seat);
      redraw();
    },
    (line) => chart?.focus(line === null || line.hidden ? null : String(line.row.seat)),
  );
  table.element.classList.add('on-result-table');
  const key = element('p', 'on-result-summary__key');
  key.setAttribute('aria-hidden', 'true');
  for (const part of POINTS_PARTS) {
    const item = element('span', 'on-result-summary__key-item');
    const swatch = element('span', `on-result-bar__part on-result-bar__part--${part}`);
    const word = element('span', '');
    write(word, copy.parts[part]);
    item.append(swatch, word);
    key.append(item);
  }
  root.append(bar, status, chartSlot, table.element, key);
  for (const node of [bar, chartSlot, table.element, key]) setHidden(node, true);

  const chartData = (): StatChartData | null => {
    if (loaded === null) return null;
    const samples = loaded.seats.map((seat) => metricSamples(seat.stats, metric));
    const ticks = mergedTicks(samples);
    const series: StatChartSeries[] = loaded.seats.map((seat, index) => {
      const s = seat.stats.seat;
      const name = deps.seatName(s);
      return {
        id: String(s),
        label: name,
        values: alignedValues(ticks, samples[index] ?? { ticks: [], values: [] }),
        colour: deps.seatColour(s),
        own: s === viewer,
        hidden: hidden.has(s),
        ...(seat.endTick === undefined
          ? {}
          : {
              endTick: metricEndTick(metric, ticks, seat.endTick) ?? seat.endTick,
              endLabel: formatMessage(copy.defeatedAt, { name, time: formatSimMinutes(seat.endTick) }),
            }),
      };
    });
    const peace = deps.peaceEnd();
    return {
      ticks,
      series,
      nowTick,
      rangeMinutes: null,
      ...(peace === null ? {} : { markers: [{ tick: peace, kind: 'peace', label: copy.peaceEnd }] }),
    };
  };

  const partsAt = (stats: SeatStatistics, tick: number): readonly number[] | null => {
    const sample = stats.score.find((s) => s.tick === tick);
    return sample === undefined ? null : POINTS_PARTS.map((part) => sample[part]);
  };

  const remakeChart = (): void => {
    if (loaded === null) return;
    const seats = loaded.seats;
    const next = createFittedChart(
      {
        kind: 'line',
        label: formatMessage(copy.chartLabel, { metric: copy.metrics[metric] }),
        variant: 'dark',
        legend: 'ends',
        readout: {
          byValue: true,
          ...(metric === 'points'
            ? {
                parts: {
                  labels: POINTS_PARTS.map((part) => copy.partsShort[part]),
                  of: (id, tick) => {
                    const seat = seats.find((s) => String(s.stats.seat) === id);
                    return seat === undefined ? null : partsAt(seat.stats, tick);
                  },
                },
              }
            : {}),
        },
      },
      chartSize.width,
      chartSize.height,
    );
    chart?.dispose();
    chart = next;
    chartSlot.replaceChildren(next.element);
    const data = chartData();
    if (data !== null) next.update(data);
  };

  /** What was read, by the outcomes as they are known now. */
  const load = (stats: readonly SeatStatistics[]): Loaded => {
    const seats = stats.map((entry): ResultSeat => {
      const outcome = deps.outcome(entry.seat);
      return {
        stats: entry,
        outcome,
        endTick: defeatEndTick(outcome, deps.defeats.tickOf(entry.seat), entry.history),
      };
    });
    const dashes = lineDashes(stats.map((entry) => ({ own: entry.seat === viewer })));
    const dashOf = new Map(stats.map((entry, index) => [entry.seat, dashes[index] ?? '']));
    const lines = resultRows(seats, deps.ranking(), nowTick, deps.livePopulation).map((row) => ({
      row,
      name: deps.seatName(row.seat),
      colour: deps.seatColour(row.seat),
      dash: dashOf.get(row.seat) ?? '',
      own: row.seat === viewer,
      plays: row.outcome === 'undecided' && deps.ended?.() !== true,
      watched: deps.watching?.() === true,
      hidden: hidden.has(row.seat),
    }));
    return { seats, lines };
  };

  const redraw = (): void => {
    if (loaded === null) return;
    loaded = load(loaded.seats.map(({ stats }) => stats));
    table.update(loaded.lines);
    const data = chartData();
    if (data !== null) chart?.update(data);
  };

  let disposed = false;
  void reading.then(
    (stats) => {
      if (disposed) return;
      loaded = load(stats);
      charted = mergedTicks(stats.map((entry) => metricSamples(entry, metric))).length >= CHART_MIN_SAMPLES;
      if (!charted) write(status, copy.tooShort);
      setHidden(status, charted);
      for (const node of [bar, chartSlot, picture]) setHidden(node, !charted);
      snapshot.disabled = !charted;
      setHidden(table.element, false);
      table.update(loaded.lines);
      relayout();
      if (charted) remakeChart();
    },
    (error: unknown) => {
      diag.warn('hud', `reading the match summary failed: ${String(error)}`);
      write(status, copy.failed);
      setHidden(picture, true);
    },
  );

  const snapshot = button('on-button');
  // In its place from the start, so the row of buttons keeps still when the figures come.
  snapshot.disabled = true;
  write(snapshot, copy.snapshot);
  setTip(snapshot, copy.snapshotTip);
  const picture = element('div', 'on-result-summary__picture');
  const saved = element('p', 'on-result-summary__saved');
  saved.setAttribute('role', 'status');
  picture.append(snapshot, saved);
  let savedTimer: ReturnType<typeof setTimeout> | null = null;
  const note = (text: string): void => {
    write(saved, text);
    if (savedTimer !== null) clearTimeout(savedTimer);
    savedTimer = setTimeout(() => write(saved, ''), SAVED_NOTE_MS);
  };
  snapshot.addEventListener('click', () => {
    const shown = loaded;
    const data = chartData();
    if (shown === null || data === null) return;
    snapshot.disabled = true;
    const { title, facts, score } = result();
    void saveSummarySnapshot(root, {
      title,
      caption: facts,
      score,
      metric: copy.metrics[metric],
      chart: data,
      lines: shown.lines,
      mapName: deps.mapName,
    })
      .then(
        (file) => note(formatMessage(copy.snapshotSaved, { file })),
        (error: unknown) => {
          diag.warn('hud', `saving the summary picture failed: ${String(error)}`);
          note(copy.snapshotFailed);
        },
      )
      .finally(() => {
        snapshot.disabled = false;
      });
  });

  let box = { width: 0, height: 0 };
  const relayout = (): void => {
    const layout = summaryLayout(box, loaded?.lines.length ?? seatCount);
    table.element.style.maxHeight = `${layout.tableMaxHeight}px`;
    root.classList.toggle('on-result-summary--narrow', !layout.barsShown);
    setHidden(key, loaded === null || !layout.keyShown);
    // The window opens at the size the statistics come to.
    root.style.minHeight = loaded === null ? `${layout.height}px` : '';
    chartSize = { width: box.width, height: layout.chartHeight };
    chart?.fit(chartSize.width, chartSize.height);
  };

  return {
    caption,
    element: root,
    withRanking,
    actions: [picture],
    fit(next) {
      box = next;
      relayout();
    },
    refresh() {
      if (loaded?.seats.some(({ stats, outcome }) => outcome !== deps.outcome(stats.seat))) redraw();
    },
    dispose() {
      disposed = true;
      if (savedTimer !== null) clearTimeout(savedTimer);
      tips.dispose();
      chip.destroy();
      chart?.dispose();
      root.remove();
    },
  };
}
