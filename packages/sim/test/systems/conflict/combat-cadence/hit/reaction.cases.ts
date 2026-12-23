import { describe, expect, it } from 'vitest';
import { CurrentAtomic, Health, MoveGoal } from '../../../../../src/components/index.js';
import { Simulation } from '../../../../../src/index.js';
import { atomicSystem } from '../../../../../src/systems/index.js';
import { nextTickCtxOf } from '../../../../fixtures/context.js';
import {
  ATTACKED_ATOMIC,
  combatCadenceContent,
  fighterAt,
  grass,
  SOLDIER_SPEAR,
  startSwing,
  VIKING,
  WOMAN,
} from '../support.js';

describe('atomicSystem - a struck civilian staggers (data-driven `82` ATTACKED atomic)', () => {
  it('gives a struck woman her 82 flinch (she has the setatomic 82 binding)', () => {
    const sim = new Simulation({ seed: 1, content: combatCadenceContent(), map: grass(3, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, SOLDIER_SPEAR);
    const woman = fighterAt(sim, 1, 0, VIKING, WOMAN, { hitpoints: 10_000 }); // survives the blow
    startSwing(sim, attacker, { target: woman, damage: 2090, hitFrames: [0] }, 27);

    atomicSystem(sim.world, nextTickCtxOf(sim)); // frame 0 = the blow lands

    const flinch = sim.world.get(woman, CurrentAtomic);
    expect(flinch.atomicId).toBe(ATTACKED_ATOMIC); // she is staggering
    expect(flinch.duration).toBe(50); // woman_attacked length
    expect(flinch.effect).toEqual({ kind: 'idle' }); // purely visual - no state mutation
  });

  it('does NOT stagger a struck woman on the move: she walks on instead of sliding under a standing clip', () => {
    const sim = new Simulation({ seed: 1, content: combatCadenceContent(), map: grass(6, 1) });
    const attacker = fighterAt(sim, 0, 0, VIKING, SOLDIER_SPEAR);
    const woman = fighterAt(sim, 1, 0, VIKING, WOMAN, { hitpoints: 10_000 });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim expected');
    sim.world.add(woman, MoveGoal, { cell: terrain.nodeAt(10, 0) }); // walking off east
    startSwing(sim, attacker, { target: woman, damage: 2090, hitFrames: [0] }, 27);

    atomicSystem(sim.world, nextTickCtxOf(sim));

    expect(sim.world.get(woman, Health).hitpoints).toBe(10_000 - 2090); // the blow landed
    expect(sim.world.has(woman, CurrentAtomic)).toBe(false); // but no flinch holds her
    expect(sim.world.get(woman, MoveGoal).cell).toBe(terrain.nodeAt(10, 0)); // and her walk stands
  });
});
