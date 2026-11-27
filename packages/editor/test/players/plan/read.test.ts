import type { ComputerSeat } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { conditionUses, emptyPlanFields, slotUsers, soldierShares } from '../../../src/players/plan/read.js';

const plan: ComputerSeat = {
  seat: 2,
  allDisabled: false,
  computerDisabled: false,
  disabledModules: [],
  defaultPosition: null,
  conditions: [{ slot: 4, kind: 'onConditions', sticky: false, mode: 'any', slots: [4, 7, 'always'] }],
  tasks: [
    { kind: 'defend', priority: 10, condition: 4, area: 'a1', min: 0, max: 5 },
    { kind: 'attack', priority: 30, condition: 7, area: null, min: 0, max: 5, rally: 'p1', stance: 'attack' },
    { kind: 'selfDestroyPlayer', condition: 4 },
  ],
  unparsed: [],
};

describe('reading a computer plan', () => {
  it('counts the references to each slot, shares the soldiers by weight and lists the unfilled fields', () => {
    expect([...conditionUses(plan)]).toEqual([
      [4, 3],
      [7, 2],
    ]);
    expect([...soldierShares(plan)]).toEqual([
      [0, 25],
      [1, 75],
    ]);
    expect(emptyPlanFields(plan)).toEqual([['defaultPosition'], ['tasks', 1, 'area']]);
  });

  it('names the rows that wait for a slot, join it or count from it', () => {
    expect(slotUsers(plan, 4)).toEqual({ conditions: [0], tasks: [0, 2] });
    expect(slotUsers(plan, 9)).toEqual({ conditions: [], tasks: [] });
  });
});
