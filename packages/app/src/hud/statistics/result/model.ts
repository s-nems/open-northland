import type { MatchOutcome, MatchRank, PlayerHistoryView, ScoreSample } from '@open-northland/sim';
import type { SeatStatistics } from '../reads.js';

/** What the summary's chart draws, one line per player. */
export const RESULT_METRICS = ['points', 'population', 'army', 'buildings', 'fallen'] as const;
export type ResultMetric = (typeof RESULT_METRICS)[number];

/** The metric the summary opens on. */
export const DEFAULT_RESULT_METRIC: ResultMetric = 'points';

/** One player's samples of a metric, on that player's own sample ticks. */
export interface MetricSamples {
  readonly ticks: readonly number[];
  readonly values: readonly number[];
}

/** Everyone the player has: grown civilians, children and fighters. */
export function populationSeries(history: PlayerHistoryView): number[] {
  const { adults, children, soldiers } = history.totals;
  return history.ticks.map((_, i) => (adults[i] ?? 0) + (children[i] ?? 0) + (soldiers[i] ?? 0));
}

export function metricSamples(stats: SeatStatistics, metric: ResultMetric): MetricSamples {
  const { history, score } = stats;
  switch (metric) {
    case 'points':
      return { ticks: score.map((sample) => sample.tick), values: score.map((sample) => sample.total) };
    case 'population':
      return { ticks: history.ticks, values: populationSeries(history) };
    case 'army':
      return { ticks: history.ticks, values: history.totals.soldiers };
    case 'buildings':
      return { ticks: history.ticks, values: history.totals.buildings };
    case 'fallen':
      return { ticks: history.ticks, values: history.totals.humansDied };
  }
}

/** Every player's sample ticks merged, ascending: the chart's one time axis. */
export function mergedTicks(samples: readonly MetricSamples[]): number[] {
  const ticks = new Set<number>();
  for (const { ticks: own } of samples) for (const tick of own) ticks.add(tick);
  return [...ticks].sort((a, b) => a - b);
}

/** A player's values on the merged `ticks`; a tick the player has no sample at is missing. */
export function alignedValues(ticks: readonly number[], samples: MetricSamples): (number | null)[] {
  const byTick = new Map<number, number>();
  for (const [index, tick] of samples.ticks.entries()) byTick.set(tick, samples.values[index] ?? 0);
  return ticks.map((tick) => byTick.get(tick) ?? null);
}

/** The highest total a player's points reached and when; null before the first sample. */
export interface PointsPeak {
  readonly value: number;
  readonly tick: number;
}

/** The first sample at the highest total, up to `endTick` when the player's line ends there. */
export function pointsPeak(score: readonly ScoreSample[], endTick?: number): PointsPeak | null {
  let peak: PointsPeak | null = null;
  for (const sample of score) {
    if (endTick !== undefined && sample.tick > endTick) break;
    if (peak === null || sample.total > peak.value) peak = { value: sample.total, tick: sample.tick };
  }
  return peak;
}

/** The last sample at or before `endTick` (the last of all without one); null without samples. */
export function finalSample<S extends { readonly tick: number }>(
  samples: readonly S[],
  endTick?: number,
): S | null {
  let found: S | null = null;
  for (const sample of samples) {
    if (endTick !== undefined && sample.tick > endTick) break;
    found = sample;
  }
  return found;
}

/**
 * The tick a defeated player's line ends at: the defeat this client saw happen, or, for a defeat it did
 * not see (a game loaded after it), the last sample the player still had people at. That fallback is an
 * approximation: a seat defeated with women or children left keeps its line to the end. Undefined for a
 * player not defeated, or one that never had people.
 */
export function defeatEndTick(
  outcome: MatchOutcome,
  seen: number | undefined,
  history: PlayerHistoryView,
): number | undefined {
  if (outcome !== 'defeat') return undefined;
  if (seen !== undefined) return seen;
  const population = populationSeries(history);
  for (let i = population.length - 1; i >= 0; i--) {
    if ((population[i] ?? 0) > 0) return history.ticks[i];
  }
  return undefined;
}

/** Metrics that only ever rise: their line may run on to the first sample after a defeat, which
 *  counts the deaths that brought it. */
const CUMULATIVE_METRICS: ReadonlySet<ResultMetric> = new Set(['fallen']);

/** Where a defeated player's line of `metric` ends: at the defeat, or for a count that only rises at
 *  the first of `ticks` from the defeat on. */
export function metricEndTick(
  metric: ResultMetric,
  ticks: readonly number[],
  endTick: number | undefined,
): number | undefined {
  if (endTick === undefined || !CUMULATIVE_METRICS.has(metric)) return endTick;
  return ticks.find((tick) => tick >= endTick) ?? endTick;
}

/** The parts of a points total as shares of it, each 0..1; all zero for a total of nothing. */
export interface PointsShares {
  readonly military: number;
  readonly economy: number;
  readonly settlement: number;
}

export const POINTS_PARTS = ['military', 'economy', 'settlement'] as const;
export type PointsPart = (typeof POINTS_PARTS)[number];

export function pointsShares(sample: Pick<ScoreSample, PointsPart | 'total'>): PointsShares {
  if (sample.total <= 0) return { military: 0, economy: 0, settlement: 0 };
  return {
    military: sample.military / sample.total,
    economy: sample.economy / sample.total,
    settlement: sample.settlement / sample.total,
  };
}

/** What the ranking sorts a seat by. */
export interface RankedSeat {
  readonly seat: number;
  readonly outcome: MatchOutcome;
  /** The tick the seat was defeated at, when known. */
  readonly endTick: number | undefined;
  readonly points: number;
}

const OUTCOME_ORDER: Readonly<Record<MatchOutcome, number>> = { victory: 0, undecided: 1, defeat: 2 };

/**
 * The seats in finishing order: winners, then those still playing, then the defeated from the last to
 * fall to the first. A goal table's own `ranking` orders the seats it decided; the rest follow their
 * points, and the defeated without a known tick go last.
 */
export function rankSeats(seats: readonly RankedSeat[], ranking: readonly MatchRank[]): number[] {
  const tableOrder = new Map(ranking.map((rank, index) => [rank.player, index]));
  const compare = (a: RankedSeat, b: RankedSeat): number => {
    const byOutcome = OUTCOME_ORDER[a.outcome] - OUTCOME_ORDER[b.outcome];
    if (byOutcome !== 0) return byOutcome;
    const ta = tableOrder.get(a.seat);
    const tb = tableOrder.get(b.seat);
    if (ta !== undefined && tb !== undefined) return ta - tb;
    if (ta !== undefined || tb !== undefined) return ta !== undefined ? -1 : 1;
    if (a.outcome === 'defeat') {
      const ea = a.endTick ?? Number.NEGATIVE_INFINITY;
      const eb = b.endTick ?? Number.NEGATIVE_INFINITY;
      if (ea !== eb) return eb - ea;
    }
    return b.points - a.points || a.seat - b.seat;
  };
  return [...seats].sort(compare).map((seat) => seat.seat);
}

/** One player's line of the summary table. */
export interface ResultRow {
  readonly seat: number;
  readonly rank: number;
  readonly outcome: MatchOutcome;
  readonly endTick: number | undefined;
  /** The points where the player's line ends, by part; null before the first sample. */
  readonly points: Pick<ScoreSample, PointsPart | 'total'> | null;
  readonly peak: PointsPeak | null;
  readonly populationMax: number;
  readonly born: number;
  readonly fallen: number;
  readonly killed: number;
  readonly built: number;
  readonly razed: number;
}

/** A seat's figures for the table, with the outcome and defeat tick the summary knows of it. */
export interface ResultSeat {
  readonly stats: SeatStatistics;
  readonly outcome: MatchOutcome;
  readonly endTick: number | undefined;
}

/** The table's rows, in the order of the match result. Samples after `nowTick`, the time the summary
 *  names, are left out, so a read that lands later never shows a figure from after it. A seat still
 *  playing counts its people now in its peak, which the minute samples may not have caught yet. */
export function resultRows(
  seats: readonly ResultSeat[],
  ranking: readonly MatchRank[],
  nowTick: number,
  livePopulation?: (seat: number) => number,
): ResultRow[] {
  const rows = seats.map(({ stats, outcome, endTick }) => {
    const until = Math.min(endTick ?? nowTick, nowTick);
    const final = finalSample(stats.score, until);
    const population = populationSeries(stats.history);
    let populationMax = endTick === undefined ? (livePopulation?.(stats.seat) ?? 0) : 0;
    for (const [i, tick] of stats.history.ticks.entries()) {
      if (tick > until) break;
      populationMax = Math.max(populationMax, population[i] ?? 0);
    }
    let razed = 0;
    for (const count of stats.combat.enemyBuildingsRazed.values()) razed += count;
    return {
      seat: stats.seat,
      outcome,
      endTick,
      points: final,
      peak: pointsPeak(stats.score, until),
      populationMax,
      born: stats.ledger.settlersBorn,
      fallen: stats.ledger.humansDied,
      killed: stats.ledger.humansKilled,
      built: stats.ledger.buildingsFinished,
      razed,
    };
  });
  const order = rankSeats(
    rows.map((row) => ({
      seat: row.seat,
      outcome: row.outcome,
      endTick: row.endTick,
      points: row.points?.total ?? 0,
    })),
    ranking,
  );
  const rankOf = new Map(order.map((seat, index) => [seat, index + 1]));
  return rows
    .map((row) => ({ ...row, rank: rankOf.get(row.seat) ?? order.length }))
    .sort((a, b) => a.rank - b.rank);
}
