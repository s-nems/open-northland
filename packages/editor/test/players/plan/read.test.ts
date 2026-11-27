import type { ComputerSeat } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { conditionUses, emptyPlanFields, soldierShares } from '../../../src/players/plan/read.js';
import { setPeopleCap, setPeopleGoal } from '../../../src/players/plan/seat.js';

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

  it("leaves the game's default people and no cap out", () => {
    expect(setPeopleGoal({ ...plan, unitLimit: 40 }, 80)).not.toHaveProperty('unitLimit');
    expect(setPeopleCap({ ...plan, maxUnitLimit: 5 }, 0)).not.toHaveProperty('maxUnitLimit');
    expect(setPeopleGoal(plan, 0).unitLimit).toBe(0);
  });
});
