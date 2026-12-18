import { components, type PlayerHistoryView, type PlayerLedger, TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  compareLasts,
  type EconomyStats,
  type GoodRow,
  goodRows,
  LASTS_LEAST_SAMPLES,
  lastsOf,
  perMinute,
  RUNS_LOW_MINUTES,
  RUNS_OUT_MINUTES,
  rangeRates,
} from '../../../../../src/hud/statistics/tabs/economy/rows.js';

const MINUTE = TICKS_PER_MINUTE;
const BREAD = 10;
const FLOUR = 11;
const SWORD = 12;
const GOLD = 13;
const NEVER_HELD = 14;

function history(
  ticks: readonly number[],
  goods: {
    readonly stock?: ReadonlyMap<number, readonly number[]>;
    readonly produced?: ReadonlyMap<number, readonly number[]>;
    readonly consumed?: ReadonlyMap<number, readonly number[]>;
  },
): PlayerHistoryView {
  const zeroes = ticks.map(() => 0);
  const totals = {} as Record<components.HistoryTotal, readonly number[]>;
  for (const total of components.HISTORY_TOTALS) totals[total] = zeroes;
  return {
    player: 0,
    ticks,
    totals,
    stock: goods.stock ?? new Map(),
    produced: goods.produced ?? new Map(),
    consumed: goods.consumed ?? new Map(),
    buildingTypes: new Map(),
    soldierKits: [],
    soldiersKilled: [],
    buildingsRazed: new Map(),
  };
}

function ledger(produced: ReadonlyMap<number, number>, consumed: ReadonlyMap<number, number>): PlayerLedger {
  return {
    humansDied: 0,
    soldiersDied: 0,
    humansKilled: 0,
    settlersBorn: 0,
    settlersTrained: new Map(),
    buildingsFinished: 0,
    buildingsLost: 0,
    goodsProduced: new Map(produced),
    goodsConsumed: new Map(consumed),
    goodsTradedIn: new Map(),
    goodsTradedOut: new Map(),
  };
}

const naming = {
  goodLabel: (good: number) => `good ${good}`,
  goodIdOf: (good: number) => (good === BREAD ? 'bread' : good === SWORD ? 'sword_short' : undefined),
};

describe('rangeRates', () => {
  it('measures a range from its first sample, not from the game start', () => {
    // A 3-minute range read at 12:30: the view starts at 9:30 and holds the samples of minutes 10 to 12.
    const view = history([10 * MINUTE, 11 * MINUTE, 12 * MINUTE], {
      produced: new Map([[BREAD, [100, 106, 112]]]),
    });
    const rates = rangeRates(view, BREAD, 9 * MINUTE + MINUTE / 2);
    expect(rates?.producedPerMinute).toBe(6);
    expect(rates?.minutes).toBe(2);
  });

  it('measures the whole game from its start, where every counter is zero', () => {
    const view = history([MINUTE, 2 * MINUTE], { consumed: new Map([[BREAD, [3, 6]]]) });
    expect(rangeRates(view, BREAD, 0)?.consumedPerMinute).toBe(3);
  });

  it('has nothing to measure before the first sample or over a single one', () => {
    expect(rangeRates(history([], {}), BREAD, 0)).toBeNull();
    expect(rangeRates(history([5 * MINUTE], {}), BREAD, 4 * MINUTE)).toBeNull();
  });
});

describe('perMinute', () => {
  it('grows a counter per minute between samples, the first from zero only at the game start', () => {
    const ticks = [MINUTE, 2 * MINUTE, 4 * MINUTE];
    expect(perMinute(ticks, [3, 5, 9], true)).toEqual([3, 2, 2]);
    expect(perMinute(ticks, [3, 5, 9], false)).toEqual([null, 2, 2]);
  });
});

describe('lastsOf and alerts', () => {
  const falling = (minutes: number) => ({
    minutes: 3,
    producedPerMinute: 0,
    consumedPerMinute: 1,
    balancePerMinute: -1,
    stock: minutes,
    lastsMinutes: minutes,
  });

  it('waits for enough samples before judging a trend', () => {
    expect(lastsOf(falling(5), LASTS_LEAST_SAMPLES - 1)).toEqual({ kind: 'early' });
    expect(lastsOf(falling(5), LASTS_LEAST_SAMPLES)).toEqual({ kind: 'falls', minutes: 5 });
    expect(lastsOf({ ...falling(5), lastsMinutes: null }, LASTS_LEAST_SAMPLES)).toEqual({ kind: 'steady' });
  });
});

describe('goodRows', () => {
  const ticks = [MINUTE, 2 * MINUTE, 3 * MINUTE, 4 * MINUTE];
  const stats: EconomyStats = {
    fromTick: 0,
    ledger: ledger(
      new Map([
        [BREAD, 8],
        [FLOUR, 4],
      ]),
      new Map([
        [BREAD, 12],
        [FLOUR, 4],
        [NEVER_HELD, 0],
      ]),
    ),
    history: history(ticks, {
      stock: new Map([
        [BREAD, [10, 8, 7, 6]],
        [FLOUR, [0, 0, 0, 0]],
        [SWORD, [2, 2, 2, 2]],
        [GOLD, [1, 0, 0, 0]],
      ]),
      produced: new Map([
        [BREAD, [2, 4, 6, 8]],
        [FLOUR, [1, 2, 3, 4]],
      ]),
      consumed: new Map([
        [BREAD, [3, 6, 9, 12]],
        [FLOUR, [1, 2, 3, 4]],
      ]),
    }),
  };
  const rows = goodRows(stats, naming);
  const row = (good: number): GoodRow | undefined => rows.find((r) => r.goodType === good);

  it('lists the goods held, made or used, and no other', () => {
    expect(rows.map((r) => r.goodType)).toEqual([BREAD, FLOUR, SWORD]);
  });

  it('reads the flow per minute and how long a falling stock lasts', () => {
    expect(row(BREAD)?.flow).toEqual({ produced: 2, consumed: 3, balance: -1 });
    expect(row(BREAD)?.lasts).toEqual({ kind: 'falls', minutes: 6 });
    expect(row(BREAD)?.alert).toBe('out');
    expect(row(BREAD)?.category).toBe('food');
  });

  it('mutes a good nothing made or used over the range', () => {
    expect(row(SWORD)?.inactive).toBe(true);
    expect(row(SWORD)?.lasts).toEqual({ kind: 'steady' });
    expect(row(FLOUR)?.inactive).toBe(false);
  });

  it('knows no stock before the first sample', () => {
    const early = goodRows({ ...stats, history: history([], {}) }, naming);
    expect(early.map((r) => r.goodType)).toEqual([BREAD, FLOUR]);
    expect(early[0]?.stock).toBeNull();
    expect(early[0]?.flow).toBeNull();
    expect(early[0]?.lasts).toEqual({ kind: 'early' });
  });
});

describe('compareLasts', () => {
  const make = (goodType: number, lasts: GoodRow['lasts'], balance: number): GoodRow => ({
    goodType,
    goodId: undefined,
    name: '',
    category: 'other',
    stock: 1,
    trend: [],
    flow: { produced: 0, consumed: 0, balance },
    lasts,
    alert: null,
    inactive: false,
  });

  it('puts the soonest to run out first, then steady goods from the weakest balance', () => {
    const rows = [
      make(1, { kind: 'steady' }, 2),
      make(2, { kind: 'falls', minutes: RUNS_LOW_MINUTES }, -1),
      make(3, { kind: 'steady' }, 0),
      make(4, { kind: 'falls', minutes: RUNS_OUT_MINUTES - 1 }, -3),
    ];
    expect([...rows].sort(compareLasts).map((row) => row.goodType)).toEqual([4, 2, 3, 1]);
  });
});
