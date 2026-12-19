import { components, type PlayerHistoryView, type PlayerLedger, TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { SeatPerson } from '../../../../../src/hud/statistics/seat-people.js';
import { composition, grownOver, homeless } from '../../../../../src/hud/statistics/tabs/people/summary.js';
import { seatPerson } from '../../../../support/statistics.js';

const MINUTE = TICKS_PER_MINUTE;

function history(ticks: readonly number[], born: readonly number[]): PlayerHistoryView {
  const totals = {} as Record<components.HistoryTotal, readonly number[]>;
  for (const total of components.HISTORY_TOTALS) totals[total] = ticks.map(() => 0);
  totals.settlersBorn = born;
  return {
    player: 0,
    ticks,
    totals,
    stock: new Map(),
    worn: new Map(),
    produced: new Map(),
    consumed: new Map(),
    buildingTypes: new Map(),
    soldierKits: [],
    soldiersKilled: [],
    buildingsRazed: new Map(),
  };
}

const ledger: Pick<PlayerLedger, 'settlersBorn' | 'humansDied'> = { settlersBorn: 9, humansDied: 4 };

describe('grownOver', () => {
  it("counts up to the ledger's count now: a range from its first sample, the whole game from zero", () => {
    const view = history([10 * MINUTE, 11 * MINUTE, 12 * MINUTE], [5, 6, 8]);
    expect(grownOver({ fromTick: 9 * MINUTE, history: view, ledger }, 'settlersBorn')).toBe(4);
    expect(grownOver({ fromTick: 0, history: view, ledger }, 'settlersBorn')).toBe(9);
    expect(grownOver({ fromTick: 0, history: history([], []), ledger }, 'humansDied')).toBe(4);
  });
});

describe('homeless', () => {
  it('lists the grown civilians without a home, never a soldier, a hero or a child', () => {
    const at = (id: number, kind: SeatPerson['kind'], housed: boolean): SeatPerson => ({
      id,
      kind,
      jobType: null,
      monster: false,
      female: false,
      fightPct: null,
      housed,
      held: [],
    });
    const people = [
      at(1, 'woman', false),
      at(2, 'worker', false),
      at(3, 'civilian', false),
      at(4, 'worker', true),
      at(5, 'soldier', false),
      at(6, 'hero', false),
      at(7, 'child', false),
    ];
    expect(homeless(people)).toEqual([1, 2, 3]);
  });
});

describe('composition', () => {
  it('counts the grown men and women who do not fight, the children with the girls among them and the fighters', () => {
    const people = [
      seatPerson(1, { kind: 'worker' }),
      seatPerson(2, { kind: 'civilian' }),
      seatPerson(3, { kind: 'woman', female: true }),
      seatPerson(4, { kind: 'child', female: true }),
      seatPerson(5, { kind: 'child' }),
      seatPerson(6, { kind: 'soldier' }),
      seatPerson(7, { kind: 'hero' }),
    ];
    expect(composition(people)).toEqual({
      men: [1, 2],
      women: [3],
      children: [4, 5],
      girls: 1,
      fighters: [6, 7],
    });
  });
});
