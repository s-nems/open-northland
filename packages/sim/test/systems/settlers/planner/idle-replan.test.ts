import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AiControl,
  COMPUTER_MODULE_IDS,
  computerModuleEnables,
  FamilyDuty,
  IdleStand,
  MoveGoal,
  NeedOrder,
  Owner,
  Position,
  Resource,
  Resting,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { positionOfNode, Simulation } from '../../../../src/index.js';
import { familySystem, plannerSystem, stampResourceFootprintData } from '../../../../src/systems/index.js';
import * as ladder from '../../../../src/systems/settlers/drives/ladder.js';
import {
  IDLE_REPLAN_PERIOD_TICKS,
  idleReplanDue,
} from '../../../../src/systems/settlers/planner/idle-replan.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { settlerAt } from '../../../fixtures/settler.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';

/**
 * An adult whose ladder found it nothing to do re-plans only on its staggered idle re-plan ticks, while an
 * order addressed to it acts on the tick it applies.
 */

const VIKING = 1;
const P0 = 0;
const HUMAN = IDLE_REPLAN_PERIOD_TICKS;
const WOODCUTTER = 1; // harvest atomic 24
const WOOD = 1;
const CHOP = 24;

afterEach(() => vi.restoreAllMocks());

function newSim(): Simulation {
  return new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(48, 32) });
}

function woodcutterAt(sim: Simulation, hx: number, hy: number): Entity {
  const e = settlerAt(sim, { jobType: WOODCUTTER, tribe: VIKING, position: positionOfNode(hx, hy) });
  sim.world.add(e, Owner, { player: P0 });
  return e;
}

/** Make `player` a machine seat whose controller, when it runs, runs no module, so nothing but the
 *  planner touches its settlers. Returns the AiControl carrier. */
function computerSeat(sim: Simulation, player = P0, controllerRuns = true): Entity {
  const carrier = sim.world.create();
  sim.world.add(carrier, AiControl, {
    player,
    modules: computerModuleEnables(Object.fromEntries(COMPUTER_MODULE_IDS.map((id) => [id, false]))),
    computerEnabled: controllerRuns,
    mapAiEnabled: !controllerRuns,
    difficulty: 'hard',
  });
  return carrier;
}

function treeAt(sim: Simulation, hx: number, hy: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, hy));
  sim.world.add(e, Resource, { goodType: WOOD, remaining: 3, harvestAtomic: CHOP });
  stampResourceFootprintData(sim.world, e, { walk: [], build: [], work: [{ dx: 0, dy: 0 }] });
  return e;
}

/** The ticks on which `planAdult` ran for `e` while the sim steps `ticks` times. */
function plannedTicks(sim: Simulation, e: Entity, ticks: number): number[] {
  const spy = vi.spyOn(ladder, 'planAdult');
  const seen: number[] = [];
  for (let i = 0; i < ticks; i++) {
    const before = spy.mock.calls.filter((args) => args[1] === e).length;
    sim.step();
    if (spy.mock.calls.filter((args) => args[1] === e).length > before) seen.push(sim.tick);
  }
  return seen;
}

describe('idle re-plan cadence', () => {
  it('an idle settler takes up new work on its next due tick, at most one period late', () => {
    const sim = newSim();
    const idler = woodcutterAt(sim, 10, 10);
    sim.step();
    while (!idleReplanDue(sim.tick, idler, HUMAN)) sim.step();
    treeAt(sim, 16, 10); // just after its beat: the longest wait

    let waited = 0;
    while (!sim.world.has(idler, MoveGoal)) {
      sim.step();
      waited++;
      expect(waited).toBeLessThanOrEqual(IDLE_REPLAN_PERIOD_TICKS);
    }
    expect(waited).toBe(IDLE_REPLAN_PERIOD_TICKS);
    expect(sim.world.has(idler, IdleStand)).toBe(false);
  });

  it('an order addressed to an idle settler acts on the tick it applies', () => {
    const sim = newSim();
    const idler = woodcutterAt(sim, 10, 10);
    sim.step();
    while (idleReplanDue(sim.tick + 1, idler, HUMAN)) sim.step();

    const orderTick = sim.tick + 1; // not its due tick
    sim.enqueueSetup({ kind: 'orderNeed', entity: idler, need: 'enjoyment' });
    expect(plannedTicks(sim, idler, 1)).toEqual([orderTick]);
    expect(sim.world.has(idler, NeedOrder)).toBe(true);
  });
});

describe('a computer seat', () => {
  it('re-plans a family duty of a map-AI-only seat every tick, indoors too', () => {
    // No computer beat and none of a human seat's wakes reach it, so a wait would outlast the duty.
    const sim = newSim();
    computerSeat(sim, P0, false);
    const held = woodcutterAt(sim, 10, 10);
    sim.world.add(held, FamilyDuty, { duty: true });
    sim.world.add(held, Resting, { at: sim.world.create() });
    const spy = vi.spyOn(ladder, 'planAdult');
    for (let tick = 1; tick <= HUMAN; tick++) plannerSystem(sim.world, { ...ctxOf(sim), tick });
    expect(spy.mock.calls).toHaveLength(HUMAN);
    spy.mockRestore();
    expect(sim.world.has(held, IdleStand)).toBe(false);
  });

  it('sends a human seat’s parent stepped out of the house back to work when its duty is stripped', () => {
    const waitsAfterStrip = (computer: boolean): boolean => {
      const sim = newSim();
      if (computer) computerSeat(sim);
      const parent = woodcutterAt(sim, 10, 10);
      sim.world.add(parent, FamilyDuty, { duty: true });
      sim.world.add(parent, Resting, { at: sim.world.create() });
      plannerSystem(sim.world, { ...ctxOf(sim), tick: 1 });
      expect(sim.world.get(parent, IdleStand)).toEqual({ standing: false });
      sim.world.remove(parent, Resting);
      // No child order claims the duty, so the family pass strips it.
      familySystem(sim.world, { ...ctxOf(sim), tick: 2 });
      expect(sim.world.has(parent, FamilyDuty)).toBe(false);
      return sim.world.has(parent, IdleStand);
    };
    expect(waitsAfterStrip(false)).toBe(false);
    expect(waitsAfterStrip(true)).toBe(true);
  });
});
