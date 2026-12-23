import { describe, expect, it } from 'vitest';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { LOAD_PASS, missionSim, PASS_TICKS, roundTrip } from './support.js';

describe('saved mission execution history', () => {
  it('counts repeated executions and continues the same history after restore', () => {
    const sim = missionSim([
      {
        active: true,
        visible: false,
        successfullIf: SUCCESSFUL_IF.all,
        goals: [],
        results: [{ opcode: 'ActivateMission', missionIndex: 0 }],
      },
    ]);
    expect(sim.missionStatus()[0]?.fireCount).toBe(0);
    sim.run(PASS_TICKS);
    expect(sim.missionStatus()[0]).toMatchObject({
      firstFiredTick: LOAD_PASS,
      lastFiredTick: PASS_TICKS,
      fireCount: 2,
    });
    const restored = roundTrip(sim);
    sim.run(PASS_TICKS);
    restored.run(PASS_TICKS);
    expect(restored.hashState()).toBe(sim.hashState());
    expect(restored.missionStatus()[0]).toMatchObject({
      firstFiredTick: LOAD_PASS,
      lastFiredTick: PASS_TICKS * 2,
      fireCount: 3,
    });
  });
});
