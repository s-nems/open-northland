import type { ComputerSeat } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { planEdit } from '../../../src/players/plan/edit.js';
import {
  setModuleRuns,
  setPeopleCap,
  setPeopleGoal,
  setPlanSwitch,
  setSoldiersPost,
} from '../../../src/players/plan/seat.js';
import { playersScript, seatRow } from '../../fixtures/players.js';

const plan: ComputerSeat = {
  seat: 2,
  switchedOff: ['roadBuild'],
  conditions: [],
  tasks: [],
};

describe("a computer seat's switches", () => {
  it("write the game's default people and no cap as no field", () => {
    expect(setPeopleGoal({ ...plan, civilians: { target: 40 } }, 80)).not.toHaveProperty('civilians');
    expect(setPeopleGoal(plan, 0).civilians).toEqual({ target: 0 });
    expect(setPeopleCap({ ...plan, civilians: { cap: 5 } }, 0)).not.toHaveProperty('civilians');
    expect(setPeopleCap(setPeopleGoal(plan, 40), 30).civilians).toEqual({ target: 40, cap: 30 });
    expect(setPeopleGoal({ ...plan, civilians: { target: 40, cap: 30 } }, 80).civilians).toEqual({ cap: 30 });
  });

  it('write a switch over the whole computer only while it is set', () => {
    const only = setPlanSwitch(plan, 'planOnly', true);
    expect(only.planOnly).toBe(true);
    expect(setPlanSwitch(only, 'planOnly', false)).toEqual(plan);
    expect(setPlanSwitch(plan, 'disabled', false)).toBe(plan);
  });

  it("keep the switched-off modules in their type's order, and a post absent, empty or an area", () => {
    expect(setModuleRuns(plan, 'collectResources', false).switchedOff).toEqual([
      'collectResources',
      'roadBuild',
    ]);
    expect(setModuleRuns(plan, 'roadBuild', true)).not.toHaveProperty('switchedOff');
    expect(setSoldiersPost(plan, null).idleArea).toBeNull();
    expect(setSoldiersPost({ ...plan, idleArea: 'a1' }, undefined)).not.toHaveProperty('idleArea');
  });

  it("drops a plan an edit made blank again from a seat that held none, and keeps another's", () => {
    const script = playersScript({ seats: [seatRow(2, 'red')] });
    const blank = setModuleRuns(plan, 'roadBuild', true);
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
