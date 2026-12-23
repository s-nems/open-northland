import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  JobAssignment,
  MoveGoal,
  Position,
  Stockpile,
} from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import { fx, ONE, Simulation } from '../../../../../src/index.js';
import { plannerSystem } from '../../../../../src/systems/index.js';
import { standingHouse } from '../../../../fixtures/buildings.js';
import { testContent } from '../../../../fixtures/content.js';
import { anchorCell, ctxOf, grassMap, VIKING, woodAt, woodcutterAt } from './support.js';

describe('atomicPlanner - walk-to-workplace drive (a BOUND operator reaches ITS station)', () => {
  const CARPENTER = 2; // the sawmill's worker job; harvests nothing (empty allowedAtomics)
  const SAWMILL = 2; // a producing workplace (recipe plank<-wood) employing the carpenter

  // The walk drive reads the JobAssignment binding an `assignWorker` order sets - the operator heads for
  // *its* mill, not the nearest one. These planner unit tests set the binding directly (the order
  // integration is exercised in test/systems/economy/jobs/assign-worker.test.ts) so they test the drive in isolation.
  function carpenterAt(sim: Simulation, x: number, y: number, boundTo?: Entity): Entity {
    const e = sim.world.create();
    sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
    addPerson(sim.world, e, {
      tribe: VIKING,
      jobType: CARPENTER,
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    });
    if (boundTo !== undefined) sim.world.add(e, JobAssignment, { workplace: boundTo });
    return e;
  }

  function sawmillAt(sim: Simulation, x: number, y: number): Entity {
    const e = sim.world.create();
    sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
    sim.world.add(e, Building, { ...standingHouse(sim.content, SAWMILL, VIKING), built: ONE, level: 0 });
    sim.world.add(e, Stockpile, { amounts: new Map() });
    return e;
  }

  it('heads for ITS bound mill even when a nearer same-type mill exists', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(7, 1) });
    sawmillAt(sim, 2, 0); // nearer (node distance 4) - but NOT this carpenter's binding
    const mine = sawmillAt(sim, 5, 0); // farther (node distance 10) - this is the bound station
    const carp = carpenterAt(sim, 0, 0, mine);

    plannerSystem(sim.world, ctxOf(sim));

    // Latched to its own mill: it walks to cell 5, not the nearer mill at 2 - two same-type workplaces
    // staff independently because each operator follows its binding, not proximity.
    expect(sim.world.get(carp, MoveGoal).cell).toBe(anchorCell(sim, 5, 0));
  });

  it('a woodcutter still prefers harvesting over walking to a workplace that does not employ it', () => {
    // The sawmill employs the carpenter, not the woodcutter, and the HQ (woodcutter slots) has no
    // recipe - so neither is a walk-to-workplace target for a woodcutter; it harvests as before.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const cutter = woodcutterAt(sim, 0, 0);
    sawmillAt(sim, 5, 0);
    woodAt(sim, 2, 0);

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.get(cutter, MoveGoal).cell).toBe(anchorCell(sim, 2, 0)); // the tree, not the mill
  });
});
