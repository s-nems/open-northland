import type { ComputerSeat } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { emptyPlanFields, refUsers, soldierShares } from '../../../src/players/plan/read.js';

const plan: ComputerSeat = {
  seat: 2,
  idleArea: null,
  conditions: [
    { id: 'c4', kind: 'combined', require: 'any', conditions: ['c4', 'sg7', 'always'] },
    { id: 'c5', kind: 'delayedChange', of: 'sg7', delaySeconds: 1 },
  ],
  tasks: [
    { kind: 'defend', weight: 10, condition: 'c4', area: 'a1', soldiers: { min: 0, max: 5 } },
    {
      kind: 'attack',
      weight: 30,
      condition: 'sg7',
      area: null,
      soldiers: { min: 0, max: 5 },
      rally: 'p1',
      orders: 'attack',
    },
    { kind: 'disband', condition: 'c4' },
  ],
};

describe('reading a computer plan', () => {
  it('shares the soldiers by weight and lists the unfilled fields', () => {
    expect([...soldierShares(plan)]).toEqual([
      [0, 25],
      [1, 75],
    ]);
    expect(emptyPlanFields(plan)).toEqual([['idleArea'], ['tasks', 1, 'area']]);
  });

  it('names the rows that wait for a condition, join it or count from it', () => {
    expect(refUsers(plan, 'c4')).toEqual({ conditions: [0], tasks: [0, 2] });
    expect(refUsers(plan, 'sg7')).toEqual({ conditions: [0, 1], tasks: [1] });
    expect(refUsers(plan, 'c9')).toEqual({ conditions: [], tasks: [] });
  });
});
