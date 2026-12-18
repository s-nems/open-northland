import { describe, expect, it } from 'vitest';
import {
  MAX_RESULT_RUNS_PER_PASS,
  type MissionDefinition,
  type MissionResultOp,
  missionResultsRun,
  SUCCESSFUL_IF,
} from '../../../src/systems/missions/script.js';

const mission = (results: readonly MissionResultOp[]): MissionDefinition => ({
  successfullIf: SUCCESSFUL_IF.all,
  active: false,
  visible: false,
  goals: [],
  results,
});
const run = (missionIndex: number): MissionResultOp => ({ opcode: 'RunMissionResults', missionIndex });

describe('the results a static read of a script sees', () => {
  it('shares one run budget among every mission, as one pass does', () => {
    const won: MissionResultOp = { opcode: 'MissionWon', player: 0 };
    const callers = Array.from({ length: 3 }, () =>
      mission(Array.from({ length: MAX_RESULT_RUNS_PER_PASS }, () => run(0))),
    );
    const read = missionResultsRun({ missions: [mission([won]), ...callers] });
    expect(read.slice(1).reduce((total, results) => total + results.length, 0)).toBe(
      MAX_RESULT_RUNS_PER_PASS,
    );
  });
});
