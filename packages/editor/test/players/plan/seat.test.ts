import type { ComputerSeat } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { planEdit } from '../../../src/players/plan/edit.js';
import { setModuleRuns, setSoldiersPost } from '../../../src/players/plan/seat.js';
import { playersScript, seatRow } from '../../fixtures/players.js';

const plan: ComputerSeat = {
  seat: 2,
  switchedOff: ['roadBuild'],
  conditions: [],
  tasks: [],
};

describe("a computer seat's switches", () => {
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
