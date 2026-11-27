import type { ComputerSeat } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { planEdit } from '../../../src/players/plan/edit.js';
import {
  setModuleRuns,
  setPeopleCap,
  setPeopleGoal,
  setSoldiersPost,
} from '../../../src/players/plan/seat.js';
import { playersScript, seatRow } from '../../fixtures/players.js';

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

  it("drops a plan an edit made blank again from a seat that held none, and keeps another's", () => {
    const script = playersScript({ seats: [seatRow(2, 'red')] });
    const blank = { ...plan, disabledModules: [] };
    /** The script an edit puts in place. */
    const written = (held: boolean) => {
      const [swap] = planEdit(script, blank, 'planSwitch', undefined, script, held).swaps;
      return swap !== undefined && 'next' in swap ? swap.next : undefined;
    };
    // The script stays as it was, which records no step.
    expect(written(false)).toBe(script);
    expect(written(true)).toMatchObject({ computer: [blank] });
  });
});
