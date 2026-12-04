import { describe, expect, it } from 'vitest';
import { missionRecords } from '../../../../src/components/index.js';
import { Rng } from '../../../../src/core/rng.js';
import { Simulation } from '../../../../src/index.js';
import type { MissionDefinition } from '../../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import { testContent } from '../../../fixtures/content.js';
import { LOAD_PASS } from '../support.js';

const SEED = 11;
/** Missions 1 to 5 wait switched off on a goal that never holds; mission 0 draws among them. */
const WAITING = [1, 2, 3, 4, 5];

function waiting(): MissionDefinition {
  return {
    successfullIf: SUCCESSFUL_IF.all,
    active: false,
    visible: false,
    goals: [{ opcode: 'False' }],
    results: [],
  };
}

/** The sim, and the generator's state just before its load pass draws. */
function drawingSim(count: number): { readonly sim: Simulation; readonly before: number } {
  const sim = new Simulation({
    seed: SEED,
    content: testContent(),
    missions: {
      missions: [
        {
          successfullIf: SUCCESSFUL_IF.all,
          active: true,
          visible: false,
          goals: [],
          results: [{ opcode: 'ActivateRandomMissions', missionIndexes: WAITING, count }],
        },
        ...WAITING.map(waiting),
      ],
    },
  });
  sim.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
  return { sim, before: sim.rng.getState() };
}

const switchedOn = (sim: Simulation): number[] =>
  missionRecords(sim.world).flatMap((record, index) => (index > 0 && record.active ? [index] : []));

describe('switching on random rules', () => {
  it('switches on as many distinct listed rules as asked, one draw of the match generator per pick', () => {
    const { sim, before } = drawingSim(2);
    sim.run(LOAD_PASS);
    const picked = switchedOn(sim);
    expect(picked).toHaveLength(2);
    expect(picked.every((index) => WAITING.includes(index))).toBe(true);
    // Each pick draws among the rules not drawn yet.
    const twin = new Rng(0);
    twin.setState(before);
    twin.int(WAITING.length);
    twin.int(WAITING.length - 1);
    expect(sim.rng.getState()).toBe(twin.getState());
  });

  it('switches every listed rule on without a draw when asked for at least as many', () => {
    const { sim, before } = drawingSim(WAITING.length + 1);
    sim.run(LOAD_PASS);
    expect(switchedOn(sim)).toEqual(WAITING);
    expect(sim.rng.getState()).toBe(before);
  });
});
