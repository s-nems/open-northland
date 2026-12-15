import { describe, expect, it } from 'vitest';
import { Age } from '../../../src/components/index.js';
import { Simulation } from '../../../src/index.js';
import { walkStepModifiersOf } from '../../../src/systems/movement/walk-cost.js';
import { testContent } from '../../fixtures/content.js';
import { settlerAt } from '../../fixtures/settler.js';

describe('walk traits', () => {
  it('are reported stale by the cache verifier after a write the world did not log', () => {
    const content = testContent();
    const sim = new Simulation({ seed: 1, content });
    const e = settlerAt(sim, { jobType: 6 });
    sim.world.add(e, Age, { ticks: 0, asOf: null, stage: 'child' });
    expect(walkStepModifiersOf(sim.world, e, content, sim.tick).age).toBe('child');
    (sim.world.get(e, Age) as { stage: string }).stage = 'baby';
    expect(sim.world.verifyCaches()).toContain(
      `walk traits of entity ${e} are stale: a write the change feed missed`,
    );
  });
});
