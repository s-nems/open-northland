import { describe, expect, it } from 'vitest';
import { MissionObjectId } from '../../../src/components/index.js';
import type { Simulation } from '../../../src/index.js';
import { untaggedAnimals } from '../../../src/systems/missions/untagged-animals.js';
import { goalSim, LOAD_PASS, POINT, spawn, WOLF } from './support.js';

const OWNER = 2;
const GROUP = 5;

function wolf(sim: Simulation, dx: number): void {
  sim.enqueueSetup({ kind: 'spawnAnimalHerd', tribe: WOLF, x: POINT.hx + dx, y: POINT.hy, count: 1 });
}

describe('the animals never given a group', () => {
  it('stay current through a stamp, a spawn and a removal, and never list a human', () => {
    const sim = goalSim({ opcode: 'TimeGone', seconds: 1 });
    wolf(sim, 0);
    wolf(sim, 4);
    spawn(sim, { player: OWNER, at: { hx: POINT.hx + 8, hy: POINT.hy } });
    sim.run(LOAD_PASS);
    const [first, second] = untaggedAnimals(sim.world);
    if (first === undefined || second === undefined) throw new Error('the fixture placed no two animals');
    expect(untaggedAnimals(sim.world)).toHaveLength(2);
    sim.world.add(first, MissionObjectId, { id: GROUP });
    expect(untaggedAnimals(sim.world)).toEqual([second]);
    wolf(sim, 12);
    sim.step();
    const [, born] = untaggedAnimals(sim.world);
    if (born === undefined) throw new Error('the spawned animal is not listed');
    sim.world.destroy(second);
    expect(untaggedAnimals(sim.world)).toEqual([born]);
    expect(sim.world.verifyCaches()).toEqual([]);
  });
});
