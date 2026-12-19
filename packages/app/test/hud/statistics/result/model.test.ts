import { type ScoreSample, TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  alignedValues,
  defeatEndTick,
  mergedTicks,
  metricEndTick,
  metricSamples,
  pointsPeak,
  pointsShares,
  rankSeats,
  resultRows,
} from '../../../../src/hud/statistics/result/model.js';
import { combatSummary, historyOf, seatStatistics } from '../../../support/statistics.js';

const MINUTE = TICKS_PER_MINUTE;
const TICKS = [MINUTE, 2 * MINUTE, 3 * MINUTE];

function score(totals: readonly number[]): ScoreSample[] {
  return totals.map((total, index) => ({
    tick: TICKS[index] ?? 0,
    military: total,
    economy: 0,
    settlement: 0,
    total,
  }));
}

describe('result summary model', () => {
  it('counts everyone a player has as population, and the own dead as fallen', () => {
    const stats = seatStatistics({
      history: historyOf(TICKS, {
        adults: [4, 5, 6],
        children: [1, 1, 0],
        soldiers: [0, 2, 3],
        humansDied: [0, 1, 4],
      }),
    });
    expect(metricSamples(stats, 'population').values).toEqual([5, 8, 9]);
    expect(metricSamples(stats, 'army').values).toEqual([0, 2, 3]);
    expect(metricSamples(stats, 'fallen').values).toEqual([0, 1, 4]);
  });

  it("puts every player's samples on one time axis, a sample one lacks missing", () => {
    const a = { ticks: [MINUTE, 3 * MINUTE], values: [1, 3] };
    const b = { ticks: [2 * MINUTE, 3 * MINUTE], values: [20, 30] };
    const ticks = mergedTicks([a, b]);
    expect(ticks).toEqual(TICKS);
    expect(alignedValues(ticks, a)).toEqual([1, null, 3]);
    expect(alignedValues(ticks, b)).toEqual([null, 20, 30]);
  });

  it('finds the first sample at the highest points, not past the line end', () => {
    const samples = score([10, 30, 30]);
    expect(pointsPeak(samples)).toEqual({ value: 30, tick: 2 * MINUTE });
    expect(pointsPeak(score([10, 5, 40]), 2 * MINUTE)).toEqual({ value: 10, tick: MINUTE });
    expect(pointsPeak([])).toBeNull();
  });

  it('ends a defeated line at the seen defeat, else at the last sample with people', () => {
    const history = historyOf(TICKS, { adults: [3, 1, 0] });
    expect(defeatEndTick('victory', 2 * MINUTE, history)).toBeUndefined();
    expect(defeatEndTick('defeat', MINUTE + 5, history)).toBe(MINUTE + 5);
    expect(defeatEndTick('defeat', undefined, history)).toBe(2 * MINUTE);
    expect(defeatEndTick('defeat', undefined, historyOf(TICKS))).toBeUndefined();
  });

  it("runs a rising count's line on to the sample after the defeat, which counts the last deaths", () => {
    expect(metricEndTick('fallen', TICKS, MINUTE + 5)).toBe(2 * MINUTE);
    expect(metricEndTick('points', TICKS, MINUTE + 5)).toBe(MINUTE + 5);
    expect(metricEndTick('fallen', TICKS, undefined)).toBeUndefined();
  });

  it('splits points into shares of their total, nothing for no points', () => {
    expect(pointsShares({ military: 1, economy: 1, settlement: 2, total: 4 })).toEqual({
      military: 0.25,
      economy: 0.25,
      settlement: 0.5,
    });
    expect(pointsShares({ military: 0, economy: 0, settlement: 0, total: 0 })).toEqual({
      military: 0,
      economy: 0,
      settlement: 0,
    });
  });

  it('ranks winners, then players still in, then the defeated from the last to fall', () => {
    const seats = [
      { seat: 0, outcome: 'defeat' as const, endTick: MINUTE, points: 900 },
      { seat: 1, outcome: 'undecided' as const, endTick: undefined, points: 10 },
      { seat: 2, outcome: 'defeat' as const, endTick: 3 * MINUTE, points: 5 },
      { seat: 3, outcome: 'victory' as const, endTick: undefined, points: 1 },
      { seat: 4, outcome: 'undecided' as const, endTick: undefined, points: 50 },
    ];
    expect(rankSeats(seats, [])).toEqual([3, 4, 1, 2, 0]);
  });

  it("follows a goal table's own order for the seats it decided", () => {
    const seats = [
      { seat: 0, outcome: 'defeat' as const, endTick: 3 * MINUTE, points: 0 },
      { seat: 1, outcome: 'defeat' as const, endTick: MINUTE, points: 0 },
    ];
    const ranking = [
      { player: 1, outcome: 'defeat' as const },
      { player: 0, outcome: 'defeat' as const },
    ];
    expect(rankSeats(seats, ranking)).toEqual([1, 0]);
  });

  it("writes a row's figures where its line ends, the ledger's counts and the enemy buildings razed", () => {
    const loser = seatStatistics({
      seat: 1,
      history: historyOf(TICKS, { adults: [5, 9, 0] }),
      score: score([10, 40, 0]),
      ledger: {
        ...seatStatistics().ledger,
        settlersBorn: 3,
        humansDied: 7,
        humansKilled: 2,
        buildingsFinished: 4,
      },
      combat: combatSummary({
        enemyBuildingsRazed: new Map([
          [10, 2],
          [11, 1],
        ]),
      }),
    });
    const winner = seatStatistics({ seat: 0, history: historyOf(TICKS), score: score([5, 6, 7]) });
    const rows = resultRows(
      [
        { stats: loser, outcome: 'defeat', endTick: 2 * MINUTE },
        { stats: winner, outcome: 'victory', endTick: undefined },
      ],
      [],
      TICKS.at(-1) ?? 0,
    );
    expect(rows.map((row) => [row.seat, row.rank])).toEqual([
      [0, 1],
      [1, 2],
    ]);
    const lost = rows[1];
    expect(lost?.points?.total).toBe(40);
    expect(lost?.populationMax).toBe(9);
    expect([lost?.born, lost?.fallen, lost?.killed, lost?.built, lost?.razed]).toEqual([3, 7, 2, 4, 3]);
  });

  it("counts a playing seat's people now in its peak, never a defeated seat's", () => {
    const LIVE_PEOPLE = 12;
    const playing = seatStatistics({ seat: 0, history: historyOf(TICKS, { adults: [5, 9, 7] }) });
    const beaten = seatStatistics({ seat: 1, history: historyOf(TICKS, { adults: [5, 9, 7] }) });
    const rows = resultRows(
      [
        { stats: playing, outcome: 'undecided', endTick: undefined },
        { stats: beaten, outcome: 'defeat', endTick: MINUTE },
      ],
      [],
      TICKS.at(-1) ?? 0,
      () => LIVE_PEOPLE,
    );
    expect(rows.map((row) => [row.seat, row.populationMax])).toEqual([
      [0, LIVE_PEOPLE],
      [1, 5],
    ]);
  });

  it('leaves out the samples a late read brings after the time the summary names', () => {
    const player = seatStatistics({ seat: 0, history: historyOf(TICKS), score: score([5, 9, 7]) });
    const [row] = resultRows([{ stats: player, outcome: 'victory', endTick: undefined }], [], MINUTE);
    expect(row?.points?.total).toBe(5);
    expect(row?.peak).toEqual({ value: 5, tick: MINUTE });
  });
});
