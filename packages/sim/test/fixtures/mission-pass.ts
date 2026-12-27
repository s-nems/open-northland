import type { Simulation } from '../../src/index.js';
import type { MissionPass } from '../../src/systems/missions/pass.js';
import { ctxOf } from './context.js';

/** A mission pass of an empty script over the world of `sim`, to run one result or one check with. */
export function missionPassOf(sim: Simulation, over: Partial<MissionPass> = {}): MissionPass {
  return {
    world: sim.world,
    ctx: ctxOf(sim),
    script: { missions: [] },
    records: [],
    counters: [],
    movedPlaces: [],
    clock: 0,
    report: () => {},
    reportFailed: () => {},
    checking: new Set(),
    halted: false,
    ...over,
  };
}
