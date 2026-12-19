import { describe, expect, it } from 'vitest';
import { formatPlayerStats } from '../../../bench/players/format.js';
import type { PlayerStatsReport, SeatCheckpoint } from '../../../bench/report/index.js';

function seat(seatId: number, tick: number, total: number): SeatCheckpoint {
  return {
    seat: seatId,
    tick,
    totals: {
      adults: 12,
      adultWomen: 5,
      children: 3,
      idleAdults: 1,
      soldiers: 4,
      housedFamilies: 2,
      housingFamilies: 3,
    },
    score: { military: 40, economy: 25, settlement: total - 65, total },
    soldiers: [{ weapon: 'sword_short', armor: 'none', soldiers: 4, meanFightPoints: 2 }],
    buildings: [{ type: 'work_farm_00', standing: 1, staffed: 1, posts: 1 }],
    goods: ['wood', 'stone', 'mud', 'wheat', 'flour', 'bread', 'water'].map((good, i) => ({
      good,
      produced: 100 - i,
      consumed: 10,
      producedPerMinute: 7 - i,
      consumedPerMinute: 1,
      stock: 5,
    })),
  };
}

const REPORT: PlayerStatsReport = {
  rateWindowMinutes: 10,
  checkpoints: [
    { label: '10 min', seats: [seat(0, 7200, 300), seat(1, 7200, 280)] },
    { label: 'end', seats: [seat(0, 14400, 520), seat(1, 14400, 610)] },
  ],
  war: [
    { seat: 0, deaths: { combat: 2, starvation: 0 }, killed: { soldier: 3 }, razed: {}, lost: {} },
    { seat: 1, deaths: {}, killed: {}, razed: { work_farm_00: 1 }, lost: { home_level_00: 1 } },
  ],
  exchange: [
    { seat: 0, tradedIn: { coin: 4 }, tradedOut: { wood: 8 }, sharedIn: {}, sharedOut: { bread: 2 } },
  ],
  buildings: [
    {
      seat: 0,
      types: [
        {
          type: 'work_bakery_00',
          standing: 3,
          unstaffed: 1,
          outputFull: 0,
          rated: 2,
          perMinute: { min: 0.5, mean: 1, max: 1.5 },
        },
        { type: 'work_farm_00', standing: 1, unstaffed: 0, outputFull: 0, rated: 0, perMinute: null },
      ],
    },
  ],
};

describe('seat statistics table', () => {
  it('prints a row per seat per checkpoint, then each seat at the end with its building output', () => {
    const text = formatPlayerStats(REPORT).join('\n');
    expect(text).toContain('player statistics at 10 min (sample tick 7200)');
    expect(text).toMatch(/\n {4}1 {6}12 {6}5 {5}3 {5}1 {9}4 {7}2\/3 .* 610 /);
    expect(text).toContain('seat 0 army: 4 sword_short/none (xp 2)');
    // The six most produced goods, the seventh left to the JSON.
    expect(text).toContain(
      'wheat +4.0/-1.0 (stock 5), flour +3.0/-1.0 (stock 5), bread +2.0/-1.0 (stock 5)\n',
    );
    expect(text).toContain(
      'seat 0 output per building per min since standing, min/mean/max: ' +
        'work_bakery_00 3 (0.5/1.0/1.5, 1 unstaffed), work_farm_00 1 (unrated)',
    );
    expect(text).toContain(
      'seat 0 goods: traded in coin 4; traded out wood 8; shared in -; shared out bread 2',
    );
    expect(text).toContain('seat 0 war: died combat 2; killed soldier 3; razed -; lost -');
    expect(text).toContain('seat 1 war: died -; killed -; razed work_farm_00 1; lost home_level_00 1');
  });
});
