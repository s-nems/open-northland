import { components, type PlayerHistoryView, type PlayerLedger, TICKS_PER_MINUTE } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { SeatPerson } from '../../../../../src/hud/statistics/seat-people.js';
import { grownOver, homeless } from '../../../../../src/hud/statistics/tabs/people/summary.js';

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
  it('counts a range from its first sample, the whole game from zero, and the ledger before any sample', () => {
    const view = history([10 * MINUTE, 11 * MINUTE, 12 * MINUTE], [5, 6, 8]);
    expect(grownOver({ fromTick: 9 * MINUTE, history: view, ledger }, 'settlersBorn')).toBe(3);
    expect(grownOver({ fromTick: 0, history: view, ledger }, 'settlersBorn')).toBe(8);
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
