import { describe, expect, it } from 'vitest';
import { missionCounters, missionRecords } from '../../../src/components/index.js';
import { Simulation } from '../../../src/index.js';
import type { MissionDefinition } from '../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { testContent } from '../../fixtures/content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';
import { enableMissions, kill, MAP_NODES, PASS_TICKS, roundTrip, spawn, stamped } from './support.js';

const RAIDERS = 2;
const FALLEN_NEEDED = 3;
const RAIDER_IDS = [1, 2, 3, 4];

/**
 * A map's counting rules end to end: a repeating rule adds one to a counter each time a raider falls,
 * counting the fallen since it was last switched on, and a second rule fires once the counter reaches
 * three.
 */
const RULES: readonly MissionDefinition[] = [
  {
    successfullIf: SUCCESSFUL_IF.all,
    active: true,
    visible: false,
    goals: [{ opcode: 'NumberOfHumansDied', player: RAIDERS, amount: 1, sinceActivation: true }],
    results: [
      { opcode: 'AddToCounter', counter: 0, amount: 1 },
      { opcode: 'ActivateMission', missionIndex: 0 },
    ],
  },
  {
    successfullIf: SUCCESSFUL_IF.all,
    active: true,
    visible: false,
    goals: [{ opcode: 'CounterIs', counter: 0, comparison: 'atLeast', value: FALLEN_NEEDED }],
    results: [{ opcode: 'Exit' }],
  },
];

describe('a counter of fallen raiders', () => {
  it('counts each fall once and fires the second rule on the third, across a save', () => {
    let sim = new Simulation({
      seed: 1,
      content: testContent(),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: { missions: RULES, counters: [0] },
    });
    for (const missionId of RAIDER_IDS) spawn(sim, { player: RAIDERS, missionId });
    enableMissions(sim);
    sim.run(PASS_TICKS);
    const counts: number[] = [];
    for (const [fallen, id] of RAIDER_IDS.slice(0, FALLEN_NEEDED).entries()) {
      kill(sim, stamped(sim, id));
      sim.run(PASS_TICKS);
      counts.push(missionCounters(sim.world)[0] ?? 0);
      // Between falls nothing else is counted, and the counter survives a save.
      sim.run(PASS_TICKS);
      expect(missionCounters(sim.world)[0]).toBe(fallen + 1);
      sim = roundTrip(sim);
    }
    expect(counts).toEqual([1, 2, 3]);
    expect(missionRecords(sim.world)[1]?.fireCount).toBe(1);
  });
});
