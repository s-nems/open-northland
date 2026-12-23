import { describe, expect, it } from 'vitest';
import { AtomicClock, atomicElapsed, CurrentAtomic } from '../../../../../src/components/index.js';
import { Simulation } from '../../../../../src/index.js';
import { atomicSystem } from '../../../../../src/systems/index.js';
import { testContent } from '../../../../fixtures/content.js';
import { fixtureTick, nextTickCtxOf } from '../../../../fixtures/context.js';
import { startAtomic } from './support.js';

describe('atomicSystem - clock + completion', () => {
  it('advances its clock and completes on the duration-th tick', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = sim.world.create();
    startAtomic(sim, e, { kind: 'idle' }, 4);

    // Ticks 1..3: still running, the clock counting up.
    for (let i = 1; i <= 3; i++) {
      atomicSystem(sim.world, nextTickCtxOf(sim));
      expect(sim.world.has(e, CurrentAtomic)).toBe(true);
      expect(atomicElapsed(sim.world.get(e, AtomicClock), fixtureTick(sim))).toBe(i);
    }
    // Tick 4: reaches the duration, applies + removes.
    atomicSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.has(e, CurrentAtomic)).toBe(false);
  });
});
