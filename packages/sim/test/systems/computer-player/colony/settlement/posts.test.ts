import { describe, expect, it } from 'vitest';
import { JobAssignment, Marriage, Settler } from '../../../../../src/components/index.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import { menPastWork } from '../../../../../src/systems/computer-player/colony/settlement/posts.js';
import { minutesToTicks } from '../../../../../src/systems/computer-player/game-phase.js';
import { addFishSwarms } from '../../../../../src/systems/economy/fish.js';
import { liveWorkFlag } from '../../../../../src/systems/economy/work-flag.js';
import { isFisherJob } from '../../../../../src/systems/readviews/index.js';
import {
  colonySettlersOf,
  colonyState,
  colonyWorld,
  editColony,
  fishingColonyContent,
  looseColonyEnv,
  mooredShip,
  SMALL_SHIP,
  stepUntil,
} from '../../../../fixtures/colony-islands.js';
import { idleBuilders, routedWorld } from '../../../../fixtures/colony-scenarios.js';
import { ctxOf } from '../../../../fixtures/context.js';

const ROUND_DUE_TICKS = minutesToTicks(30);
const SITE_DUE_TICKS = minutesToTicks(2);
const SCOUT_DUE_TICKS = minutesToTicks(12);
const SECOND_SHIP_AT = { x: 90, y: 100 };
const FOUND_DUE_TICKS = minutesToTicks(16);
const SEED = 7;
/** A swarm in the strait off the east island's shore, and its fish. */
const EAST_FISH_AT = { hx: 134, hy: 60 };
const FISH_IN_SWARM = 40;
const GATHER_DUE_TICKS = minutesToTicks(4);

describe("a colony's men past work", () => {
  it('are its unwed builders first, past the crew it keeps, so a wed man stays', () => {
    const { sim } = routedWorld();
    expect(stepUntil(sim, ROUND_DUE_TICKS, () => colonyState(sim)?.phase === 'running')).toBe(true);
    const { husband } = idleBuilders(sim);
    const wife = sim.world.get(husband, Marriage).spouse;
    sim.world.remove(husband, Marriage); // unwed, then wed the man who goes first
    const colony = editColony(sim);
    const unwed = menPastWork(looseColonyEnv(sim, colony), colony);
    const first = unwed[0];
    if (first === undefined) throw new Error('setup: no man past work');
    sim.world.add(first, Marriage, { spouse: wife, child: null });
    sim.world.add(wife, Marriage, { spouse: first, child: null });
    const past = menPastWork(looseColonyEnv(sim, colony), colony);
    expect(past).not.toContain(first);
    expect(past).toHaveLength(unwed.length);
  });
});

describe('a running colony', () => {
  it('sets its fishers by the shore with a flag of their own, not at the store, so each catch is set down there', () => {
    const sim = colonyWorld(SEED, fishingColonyContent());
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('setup: no terrain');
    addFishSwarms(sim.world, terrain, [{ ...EAST_FISH_AT, count: FISH_IN_SWARM }]);
    stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
    mooredShip(sim);
    stepUntil(sim, SCOUT_DUE_TICKS, () => colonyState(sim)?.phase === 'fittingOut');
    mooredShip(sim, SMALL_SHIP, SECOND_SHIP_AT);
    expect(stepUntil(sim, FOUND_DUE_TICKS, () => colonyState(sim)?.phase === 'running')).toBe(true);
    const fishers = (): Entity[] => {
      const ctx = ctxOf(sim);
      return colonySettlersOf(sim).filter((e) => isFisherJob(ctx.content, sim.world.get(e, Settler).jobType));
    };
    expect(stepUntil(sim, GATHER_DUE_TICKS, () => fishers().length > 0)).toBe(true);
    for (const e of fishers()) {
      expect(sim.world.has(e, JobAssignment)).toBe(false);
      expect(liveWorkFlag(sim.world, e)).toBeDefined();
    }
  });
});
