import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { missionCounters } from '../../../../src/components/index.js';
import { Simulation } from '../../../../src/index.js';
import type { MissionResultOp } from '../../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import { testContent } from '../../../fixtures/content.js';
import { failedResultsNow, LOAD_PASS } from '../support.js';

const OWNER = 0;
const LINE = 1;
const STRING = 4;
const SECOND = 9;

/** A mapless world whose one mission fires `results` on the load pass, with counters starting at
 *  `counters` and a second mission listing its goal text with counter 0. */
function countingSim(results: readonly MissionResultOp[], counters: readonly number[]): Simulation {
  const sim = new Simulation({
    seed: 1,
    content: testContent(),
    missions: {
      missions: [
        { successfullIf: SUCCESSFUL_IF.all, active: true, visible: false, goals: [], results },
        {
          successfullIf: SUCCESSFUL_IF.all,
          active: false,
          visible: true,
          description: STRING,
          descriptionCounter: 0,
          goals: [],
          results: [],
        },
      ],
      counters,
    },
  });
  sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
  return sim;
}

describe('the counter results', () => {
  it('set a counter, add either sign to it, and stop a sum at the 32-bit ends', () => {
    const sim = countingSim(
      [
        { opcode: 'SetCounter', counter: 0, value: 5 },
        { opcode: 'AddToCounter', counter: 0, amount: -7 },
        { opcode: 'AddToCounter', counter: 1, amount: 2 },
        { opcode: 'AddToCounter', counter: 2, amount: -2 },
      ],
      [0, INT32_MAX - 1, INT32_MIN + 1],
    );
    sim.run(LOAD_PASS);
    expect(missionCounters(sim.world)).toEqual([-2, INT32_MAX, INT32_MIN]);
  });

  it('take away, multiply, divide rounding down, and leave a counter divided by zero', () => {
    const sim = countingSim(
      [
        { opcode: 'AddToCounter', counter: 0, amount: 4, operation: 'subtract' },
        { opcode: 'AddToCounter', counter: 1, amount: 2, operation: 'divide' },
        { opcode: 'AddToCounter', counter: 2, amount: 2, operation: 'divide' },
        { opcode: 'AddToCounter', counter: 3, amount: 0, operation: 'divide' },
        { opcode: 'AddToCounter', counter: 4, amount: INT32_MAX, operation: 'multiply' },
        { opcode: 'AddToCounter', counter: 5, amount: -1, operation: 'divide' },
        { opcode: 'AddToCounter', counter: 6, amount: -5, operation: 'multiply' },
      ],
      [10, 7, -7, 5, 3, INT32_MIN, 0],
    );
    sim.run(LOAD_PASS);
    // Zero times a negative number is zero, never the negative zero a save would not keep.
    expect(missionCounters(sim.world)).toEqual([6, 3, -4, 5, INT32_MAX, INT32_MAX, 0]);
  });

  it('report a counter the script lacks as the map being wrong', () => {
    const sim = countingSim([{ opcode: 'SetCounter', counter: 3, value: 1 }], [0]);
    sim.run(LOAD_PASS);
    expect(failedResultsNow(sim)).toEqual(['SetCounter']);
  });

  it('print the live counter in an info line and in a goal text that names it', () => {
    const sim = countingSim(
      [
        {
          opcode: 'ShowInfoCounter',
          player: OWNER,
          index: LINE,
          stringId: STRING,
          counter: 0,
          extra: SECOND,
        },
        { opcode: 'AddToCounter', counter: 0, amount: 4 },
      ],
      [2],
    );
    expect(sim.missionStatus()[1]?.counter).toBe(2);
    sim.run(LOAD_PASS);
    expect(sim.infoLines(OWNER)).toEqual([{ index: LINE, stringId: STRING, count: 6, extra: SECOND }]);
    expect(sim.missionStatus()[1]?.counter).toBe(6);
  });
});
