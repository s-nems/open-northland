import { describe, expect, it } from 'vitest';
import { Stockpile, stampMissionId } from '../../../../src/components/index.js';
import { recountHerdRows } from '../../../../src/systems/index.js';
import { executeResult } from '../../../../src/systems/missions/results/index.js';
import { missionPassOf } from '../../../fixtures/mission-pass.js';
import { COW_GOOD, cowAt, ctxOf, farmAt, livestockSim } from '../../livestock/support.js';

const OWNER = 0;
const TAKEN = 7;

describe('RemoveAnimals', () => {
  it("recounts a farm's row for the animals it takes out of the herd", () => {
    const sim = livestockSim();
    const { world } = sim;
    const farm = farmAt(sim, 20, 20, { owner: OWNER });
    const taken = cowAt(sim, 22, 20, { owner: OWNER, farm });
    cowAt(sim, 24, 20, { owner: OWNER, farm });
    stampMissionId(world, taken, TAKEN);
    recountHerdRows(world, ctxOf(sim), farm);
    expect(world.get(farm, Stockpile).amounts.get(COW_GOOD)).toBe(2);

    executeResult(missionPassOf(sim), 0, { opcode: 'RemoveAnimals', objectId: TAKEN });

    expect(world.isAlive(taken)).toBe(false);
    expect(world.get(farm, Stockpile).amounts.get(COW_GOOD)).toBe(1);
  });
});
