import type { ComputerSeat } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  setModuleRuns,
  setPeopleCap,
  setPeopleGoal,
  setSoldiersPost,
} from '../../../src/players/plan/seat.js';

const plan: ComputerSeat = {
  seat: 2,
  allDisabled: false,
  computerDisabled: false,
  disabledModules: ['roadBuild'],
  conditions: [],
  tasks: [],
  unparsed: [],
};

describe("a computer seat's switches", () => {
  it("write the game's default people and no cap as no field", () => {
    expect(setPeopleGoal({ ...plan, unitLimit: 40 }, 80)).not.toHaveProperty('unitLimit');
    expect(setPeopleGoal(plan, 0).unitLimit).toBe(0);
    expect(setPeopleCap({ ...plan, maxUnitLimit: 5 }, 0)).not.toHaveProperty('maxUnitLimit');
    expect(setPeopleCap(plan, 30).maxUnitLimit).toBe(30);
  });

  it("keep the switched-off modules in their type's order, and a post absent, empty or an area", () => {
    expect(setModuleRuns(plan, 'collectResources', false).disabledModules).toEqual([
      'collectResources',
      'roadBuild',
    ]);
    expect(setModuleRuns(plan, 'roadBuild', true).disabledModules).toEqual([]);
    expect(setSoldiersPost(plan, null).defaultPosition).toBeNull();
    expect(setSoldiersPost({ ...plan, defaultPosition: 'a1' }, undefined)).not.toHaveProperty(
      'defaultPosition',
    );
  });
});
