import { type GoodRates, goodRates, type PlayerHistoryView, TICKS_PER_MINUTE } from '@open-northland/sim';
import type { SeatStatistics } from '../../reads.js';
import type { StatisticsNaming } from '../../tab.js';

/** Game minutes of stock left under which a falling good runs out soon: drawn as a problem. */
export const RUNS_OUT_MINUTES = 10;
/** Game minutes of stock left under which a falling good runs low: drawn as a warning. */
export const RUNS_LOW_MINUTES = 30;
/** Samples a "lasts for" figure waits for, so the first minutes' start-up is not read as a trend. */
export const LASTS_LEAST_SAMPLES = 3;

/** How long a good's stock lasts: a falling one's minutes, a steady or growing one, or too early to say. */
export type GoodLasts =
  | { readonly kind: 'falls'; readonly minutes: number }
  | { readonly kind: 'steady' }
  | { readonly kind: 'early' };

/** A falling good about to run out, or running low; null for neither. */
export type GoodAlert = 'out' | 'low' | null;

/** A good's flow over the shown range, in units per minute. */
export interface GoodFlow {
  readonly produced: number;
  readonly consumed: number;
  readonly balance: number;
}

export interface GoodRow {
  readonly goodType: number;
  /** The content id its icon is painted by, undefined for a type the catalog does not know. */
  readonly goodId: string | undefined;
  readonly name: string;
  /** Units held at the last sample; null before the first sample. */
  readonly stock: number | null;
  /** Units held at each sample of the range. */
  readonly trend: readonly number[];
  /** Null before the first sample. */
  readonly flow: GoodFlow | null;
  readonly lasts: GoodLasts;
  readonly alert: GoodAlert;
  /** Nothing made and nothing used over the range: drawn muted below the rest. */
  readonly inactive: boolean;
}

/**
 * `goodType`'s rates over the whole view: from its first sample, or from the game's start when the view
 * starts there. Null for a view without the samples to measure over.
 */
export function rangeRates(history: PlayerHistoryView, goodType: number, fromTick: number): GoodRates | null {
  const first = history.ticks[0];
  const last = history.ticks.at(-1);
  if (first === undefined || last === undefined) return null;
  const windowTicks = fromTick === 0 ? last : last - first;
  return windowTicks > 0 ? goodRates(history, goodType, windowTicks) : null;
}

/**
 * A cumulative counter's growth per minute between each sample and the one before it. The first sample
 * of a view that starts at the game's start grows from zero; of any other view it has no rate (null).
 */
export function perMinute(
  ticks: readonly number[],
  counter: readonly number[],
  fromGameStart: boolean,
): (number | null)[] {
  return ticks.map((tick, index) => {
    const before = index === 0 ? (fromGameStart ? 0 : undefined) : ticks[index - 1];
    if (before === undefined || tick <= before) return null;
    const grown = (counter[index] ?? 0) - (index === 0 ? 0 : (counter[index - 1] ?? 0));
    return grown / ((tick - before) / TICKS_PER_MINUTE);
  });
}

export function lastsOf(rates: GoodRates | null, samples: number): GoodLasts {
  if (rates === null || samples < LASTS_LEAST_SAMPLES) return { kind: 'early' };
  return rates.lastsMinutes === null ? { kind: 'steady' } : { kind: 'falls', minutes: rates.lastsMinutes };
}

export function alertOf(lasts: GoodLasts): GoodAlert {
  if (lasts.kind !== 'falls') return null;
  if (lasts.minutes < RUNS_OUT_MINUTES) return 'out';
  return lasts.minutes < RUNS_LOW_MINUTES ? 'low' : null;
}

const NO_STOCK: ReadonlyMap<number, number> = new Map();

/** What the rows are read from. */
export type EconomyStats = Pick<SeatStatistics, 'fromTick' | 'ledger' | 'history'>;

/** The goods the seat holds now or at the last sample, or ever made or used: every other good of the
 *  catalog stays off the list. */
function listedGoods(stats: EconomyStats, live: ReadonlyMap<number, number>): number[] {
  const goods = new Set<number>();
  for (const [good, units] of stats.ledger.goodsProduced) if (units > 0) goods.add(good);
  for (const [good, units] of stats.ledger.goodsConsumed) if (units > 0) goods.add(good);
  for (const [good, series] of stats.history.stock) if ((series.at(-1) ?? 0) > 0) goods.add(good);
  for (const [good, units] of live) if (units > 0) goods.add(good);
  return [...goods].sort((a, b) => a - b);
}

/** `goodType`'s row over `stats`, listed or not: a chain link may name a good the seat never had. */
export function goodRow(
  stats: EconomyStats,
  goodType: number,
  naming: Pick<StatisticsNaming, 'goodLabel' | 'goodIdOf'>,
  live: ReadonlyMap<number, number> = NO_STOCK,
): GoodRow {
  const { history } = stats;
  const samples = history.ticks.length;
  const goodId = naming.goodIdOf(goodType);
  const rates = rangeRates(history, goodType, stats.fromTick);
  const lasts = lastsOf(rates, samples);
  const stock = history.stock.get(goodType);
  return {
    goodType,
    goodId,
    name: naming.goodLabel(goodType) ?? goodId ?? `#${goodType}`,
    // Before the first sample the live stock stands in, so a good held from the start shows at once.
    stock: samples === 0 ? (live.get(goodType) ?? null) : (stock?.at(-1) ?? 0),
    trend: stock ?? history.ticks.map(() => 0),
    flow:
      rates === null
        ? null
        : {
            produced: rates.producedPerMinute,
            consumed: rates.consumedPerMinute,
            balance: rates.balancePerMinute,
          },
    lasts,
    alert: alertOf(lasts),
    inactive: rates !== null && rates.producedPerMinute === 0 && rates.consumedPerMinute === 0,
  };
}

/** One row per listed good of `stats` and of the seat's `live` stock, in good type order. */
export function goodRows(
  stats: EconomyStats,
  naming: Pick<StatisticsNaming, 'goodLabel' | 'goodIdOf'>,
  live: ReadonlyMap<number, number> = NO_STOCK,
): GoodRow[] {
  return listedGoods(stats, live).map((goodType) => goodRow(stats, goodType, naming, live));
}

/** A falling good's minutes; a steady one after every falling one. */
const lastsKey = (row: GoodRow): number =>
  row.lasts.kind === 'falls' ? row.lasts.minutes : Number.POSITIVE_INFINITY;

/** "Lasts for" ascending: the soonest to run out first, then the steady goods from the weakest balance. */
export function compareLasts(a: GoodRow, b: GoodRow): number {
  const by = lastsKey(a) - lastsKey(b);
  if (by !== 0 && !Number.isNaN(by)) return by;
  return (a.flow?.balance ?? 0) - (b.flow?.balance ?? 0);
}

/** The edible goods summed: their stock now and over the range, and their flow. */
export interface FoodTotal {
  readonly stock: number | null;
  readonly flow: GoodFlow | null;
  readonly lasts: GoodLasts;
  readonly alert: GoodAlert;
}

/** `rows`' sum over the goods `edible` keeps, read as one good: how long the food lasts at the
 *  balance of every food together. */
export function foodTotal(
  rows: readonly GoodRow[],
  edible: (goodType: number) => boolean,
  samples: number,
): FoodTotal {
  const eaten = rows.filter((row) => edible(row.goodType));
  const stock = eaten.some((row) => row.stock !== null)
    ? eaten.reduce((sum, row) => sum + (row.stock ?? 0), 0)
    : null;
  const flows = eaten.flatMap((row) => (row.flow === null ? [] : [row.flow]));
  const flow =
    flows.length === 0
      ? null
      : {
          produced: flows.reduce((sum, f) => sum + f.produced, 0),
          consumed: flows.reduce((sum, f) => sum + f.consumed, 0),
          balance: flows.reduce((sum, f) => sum + f.balance, 0),
        };
  const lasts: GoodLasts =
    flow === null || samples < LASTS_LEAST_SAMPLES
      ? { kind: 'early' }
      : flow.balance < 0
        ? { kind: 'falls', minutes: (stock ?? 0) / -flow.balance }
        : { kind: 'steady' };
  return { stock, flow, lasts, alert: alertOf(lasts) };
}
