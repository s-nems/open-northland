import { describe, expect, it } from 'vitest';
import { missionCounters } from '../../src/components/index.js';
import {
  exportSaveGame,
  restoreSimulation,
  Simulation,
  savedMissionCounters,
  serializeSaveGame,
  withMissionCounters,
} from '../../src/index.js';
import { type MissionScript, SUCCESSFUL_IF } from '../../src/systems/missions/index.js';
import { testContent } from '../fixtures/content.js';

const SCRIPT: MissionScript = {
  missions: [{ active: true, visible: false, successfullIf: SUCCESSFUL_IF.all, goals: [], results: [] }],
  counters: [3, 4, 5],
};

function counting(counterStarts?: readonly number[]): Simulation {
  const sim = new Simulation({ seed: 1, content: testContent(), missions: SCRIPT });
  sim.enqueueSetup({
    kind: 'setMissionsEnabled',
    enabled: true,
    ...(counterStarts === undefined ? {} : { counterStarts }),
  });
  return sim;
}

describe('the counters a world takes from another', () => {
  it('start at the values given with the script, the rest at their own, also from a save taken before it loads', () => {
    const sim = counting([-7, 0]);
    const unloaded = exportSaveGame(sim);
    expect(savedMissionCounters(unloaded)).toBeNull();
    const restored = restoreSimulation(unloaded, { content: sim.content, missions: SCRIPT });
    for (const world of [sim, restored]) {
      world.step();
      expect(missionCounters(world.world)).toEqual([-7, 0, 5]);
    }
  });

  it('are written into a save by index, with nothing else of it changed', () => {
    const sim = counting();
    sim.step();
    const save = exportSaveGame(sim);
    const handed = withMissionCounters(save, [9, 8]);
    expect(savedMissionCounters(save)).toEqual([3, 4, 5]);
    expect(savedMissionCounters(handed)).toEqual([9, 8, 5]);
    expect(serializeSaveGame(withMissionCounters(handed, [3, 4]))).toBe(serializeSaveGame(save));
    const restored = restoreSimulation(handed, { content: sim.content, missions: SCRIPT });
    expect(missionCounters(restored.world)).toEqual([9, 8, 5]);
  });
});
