import { describe, expect, it } from 'vitest';
import { CurrentAtomic, MoveGoal, Position, Resource } from '../../../../../src/components/index.js';
import { fx, Simulation } from '../../../../../src/index.js';
import {
  anchorOnlyFootprint,
  plannerSystem,
  stampResourceFootprintData,
} from '../../../../../src/systems/index.js';
import { testContent } from '../../../../fixtures/content.js';
import { anchorCell, ctxOf, grassMap, WOOD, woodAt, woodcutterAt } from './support.js';

describe('atomicPlanner - choosing the next atomic', () => {
  it('picks the NEAREST harvestable resource (Manhattan), tie-broken by cell id', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const cutter = woodcutterAt(sim, 0, 0);
    woodAt(sim, 4, 0); // node distance 8
    woodAt(sim, 2, 0); // node distance 4 - should win
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(cutter, MoveGoal).cell).toBe(anchorCell(sim, 2, 0));
  });

  it('does not harvest a resource its job is not allowed to (data-driven gate)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const cutter = woodcutterAt(sim, 0, 0);
    // A resource harvested with a different atomic the woodcutter does not have in allowedAtomics.
    const e = sim.world.create();
    sim.world.add(e, Position, { x: fx.fromInt(3), y: fx.fromInt(0) });
    sim.world.add(e, Resource, { goodType: WOOD, remaining: 5, harvestAtomic: 99 });
    stampResourceFootprintData(sim.world, e, anchorOnlyFootprint());
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(cutter, MoveGoal)).toBe(false); // nothing it may harvest -> idle
    expect(sim.world.has(cutter, CurrentAtomic)).toBe(false);
  });

  it('ignores a depleted resource (remaining 0)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const cutter = woodcutterAt(sim, 0, 0);
    woodAt(sim, 3, 0, 0); // depleted
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(cutter, MoveGoal)).toBe(false);
  });
});
