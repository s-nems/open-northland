import {
  type BuildingTypeCount,
  type HistoryTotal,
  historyPages,
  joinPlayerSeries,
  type PageSlice,
  type SoldierKitCount,
  soldierKitOf,
} from '../components/index.js';
import { TICKS_PER_MINUTE } from '../core/loop.js';
import type { World } from '../ecs/world.js';

/** One figure per sample of a {@link PlayerHistoryView}, aligned with its `ticks`. */
type Series = readonly number[];

/** One player's sampled history over a tick range as detached columns; a map holds only the keys the
 *  player ever had a figure for. */
export interface PlayerHistoryView {
  readonly player: number;
  /** The tick of each sample, ascending. Old samples lie farther apart than recent ones. */
  readonly ticks: Series;
  readonly totals: Readonly<Record<HistoryTotal, Series>>;
  /** Good type -> units held, units worn in equipment slots, and units counted produced and consumed
   *  since the game began. Stock and worn together change by produced less consumed, but for trade,
   *  another player's shared store, a script's gifts and goods lost: a razed store, a fallen man's gear
   *  or a heap out of reach. */
  readonly stock: ReadonlyMap<number, Series>;
  readonly worn: ReadonlyMap<number, Series>;
  readonly produced: ReadonlyMap<number, Series>;
  readonly consumed: ReadonlyMap<number, Series>;
  readonly buildingTypes: ReadonlyMap<number, Readonly<Record<keyof BuildingTypeCount, Series>>>;
  /** The fighters by the weapon and armor good they hold, in the order the kits first appeared. */
  readonly soldierKits: readonly SoldierKitSeries[];
  /** An enemy player's soldiers killed since the game began, by the kit they held. */
  readonly soldiersKilled: readonly KilledKitSeries[];
  /** Building type -> an enemy player's standing buildings razed since the game began. */
  readonly buildingsRazed: ReadonlyMap<number, Series>;
}

/** The soldiers of one kit killed, a slot's good undefined while empty. */
export interface KilledKitSeries {
  readonly weaponGood: number | undefined;
  readonly armorGood: number | undefined;
  readonly killed: Series;
}

/** The fighters holding one kit, a slot's good undefined while empty. */
export interface SoldierKitSeries extends Readonly<Record<keyof SoldierKitCount, Series>> {
  readonly weaponGood: number | undefined;
  readonly armorGood: number | undefined;
}

/** The index of the first entry of the ascending `ticks` not below `tick`. */
function lowerBound(ticks: Series, tick: number): number {
  let lo = 0;
  let hi = ticks.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((ticks[mid] as number) < tick) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The tick of the latest sample taken at or before `tick`, 0 when there is none: where a view starts
 *  that must hold a sample that old, since old samples lie minutes apart. */
export function sampleTickAtOrBefore(world: World, tick: number): number {
  let latest = 0;
  for (const page of historyPages(world)) {
    const index = lowerBound(page.ticks, tick + 1) - 1;
    if (index < 0) break;
    latest = page.ticks[index] ?? latest;
  }
  return latest;
}

/**
 * `player`'s samples taken from `fromTick` to `toTick`, both inclusive; a player never sampled reads
 * zero throughout. Headless: a bench script and the HUD read the same view.
 */
export function playerHistory(
  world: World,
  player: number,
  fromTick = 0,
  toTick = Number.POSITIVE_INFINITY,
): PlayerHistoryView {
  const slices: PageSlice[] = [];
  const ticks: number[] = [];
  for (const page of historyPages(world)) {
    const from = lowerBound(page.ticks, fromTick);
    const to = lowerBound(page.ticks, toTick + 1);
    if (from === to) continue;
    slices.push({ page, from, to });
    for (let i = from; i < to; i++) ticks.push(page.ticks[i] as number);
  }
  const { soldierKits, soldiersKilled, ...series } = joinPlayerSeries(slices, player);
  return {
    player,
    ticks,
    ...series,
    soldierKits: [...soldierKits].map(([key, record]) => ({ ...soldierKitOf(key), ...record })),
    soldiersKilled: [...soldiersKilled].map(([key, killed]) => ({ ...soldierKitOf(key), killed })),
  };
}

/** A good's flow over a window of a {@link PlayerHistoryView}, in units per minute of game time. */
export interface GoodRates {
  /** Game minutes the window really spans; samples merged by age can make it longer than asked for. */
  readonly minutes: number;
  readonly producedPerMinute: number;
  readonly consumedPerMinute: number;
  /** Produced less consumed. Trade, shared stores and gifts are no part of it. */
  readonly balancePerMinute: number;
  /** Units held at the window's end. */
  readonly stock: number;
  /** Minutes the stock lasts at the balance, or null while the balance is not negative. */
  readonly lastsMinutes: number | null;
}

/**
 * The rates of `goodType` over the last `windowTicks` of `history`: from its last sample back to the
 * latest sample at least that far behind it, or to the game's start, where every counter is zero, when
 * the view holds none that old. So the view must reach back at least the window. Null for a view without
 * samples.
 */
export function goodRates(
  history: PlayerHistoryView,
  goodType: number,
  windowTicks: number,
): GoodRates | null {
  const last = history.ticks.length - 1;
  const end = history.ticks[last];
  if (end === undefined) return null;
  // The last sample at or before the window's start; -1 stands for the game's start.
  const first = lowerBound(history.ticks, end - windowTicks + 1) - 1;
  const start = first < 0 ? 0 : (history.ticks[first] as number);
  const grown = (series: Series | undefined): number =>
    (series?.[last] ?? 0) - (first < 0 ? 0 : (series?.[first] ?? 0));
  const minutes = (end - start) / TICKS_PER_MINUTE;
  const producedPerMinute = grown(history.produced.get(goodType)) / minutes;
  const consumedPerMinute = grown(history.consumed.get(goodType)) / minutes;
  const balancePerMinute = producedPerMinute - consumedPerMinute;
  const stock = history.stock.get(goodType)?.[last] ?? 0;
  return {
    minutes,
    producedPerMinute,
    consumedPerMinute,
    balancePerMinute,
    stock,
    lastsMinutes: balancePerMinute < 0 ? stock / -balancePerMinute : null,
  };
}
