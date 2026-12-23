import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  Carrying,
  Chat,
  type CurrentAtomicState,
  DeliveryFlag,
  Engagement,
  FamilyDuty,
  FarmTask,
  Fleeing,
  Garrison,
  IdleStand,
  MoveGoal,
  Owner,
  PathRequest,
  PickupClaim,
  Resting,
  Rider,
  Stranded,
  SupplyRun,
  TALK_ATOMIC_ID,
  UnreachableGoals,
  UnreachableTargets,
  Wedding,
  WorkFlag,
  YardDeliveryRoute,
} from '../../../../src/components/index.js';
import { ZERO } from '../../../../src/core/fixed.js';
import type { Entity, World } from '../../../../src/ecs/world.js';
import { positionOfNode, Simulation } from '../../../../src/index.js';
import type { NodeId } from '../../../../src/nav/terrain/index.js';
import { BattleFront } from '../../../../src/systems/conflict/battle-alert.js';
import type { ShelterSites } from '../../../../src/systems/defence/index.js';
import { collectFarmClaims } from '../../../../src/systems/settlers/drives/farming/index.js';
import { wakeIdle } from '../../../../src/systems/settlers/planner/idle-replan.js';
import { idleRelease, releaseStaleIntent } from '../../../../src/systems/settlers/planner/replan.js';
import { collectSupplyTally } from '../../../../src/systems/stores/index.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { settlerAt } from '../../../fixtures/settler.js';
import { grassNodeMap } from '../../../fixtures/terrain.js';

/**
 * The planner sweep passes by a settler whose visit would change nothing: an atomic or a live route
 * holds it and it carries nothing the release reconciles, or it stands idle off its re-plan beat.
 * Everyone else is visited in ascending id, including a settler an earlier visit in the same pass woke.
 */
const GOAL = 7 as NodeId;
const NO_SHELTERS: ShelterSites = new Map();
const WALK_ATOMIC = 1;
const CRAFT_ATOMIC = 2;
const ATOMIC_TICKS = 10;
const ALARMED = 0;
const CALM = 1;
const WOODCUTTER = 1;
const PLANK = 2;

function atomic(effect: CurrentAtomicState['effect'], atomicId: number): CurrentAtomicState {
  return { atomicId, duration: ATOMIC_TICKS, effect, targetEntity: null, targetTile: null };
}

/** Send `e` along a whole yard route to a new delivery flag: bound to it, carrying the routed good.
 *  Returns the flag. */
function routeToYard(world: World, e: Entity): Entity {
  const flag = world.create();
  world.add(flag, DeliveryFlag, {});
  world.add(e, WorkFlag, { flag, radius: 1 });
  world.add(e, Carrying, { goodType: PLANK, amount: 1 });
  world.add(e, YardDeliveryRoute, { flag, goodType: PLANK, goal: GOAL, failed: false });
  return flag;
}

/** Every state a settler may meet the sweep in, crossed with every marker the release reads. */
const STATES: Record<string, (world: World, e: Entity) => void> = {
  standing: () => {},
  held: (world, e) => addCurrentAtomic(world, e, atomic({ kind: 'move', to: { x: 0, y: 0 } }, WALK_ATOMIC)),
  crafting: (world, e) =>
    addCurrentAtomic(world, e, atomic({ kind: 'produce', recipeOutput: PLANK }, CRAFT_ATOMIC)),
  walking: (world, e) => world.add(e, MoveGoal, { cell: GOAL }),
  routing: (world, e) => world.add(e, PathRequest, { start: GOAL, goal: GOAL, failed: false }),
  stranded: (world, e) => {
    world.add(e, PathRequest, { start: GOAL, goal: GOAL, failed: true });
    world.add(e, Stranded, { retryAt: 0 });
  },
  talking: (world, e) => addCurrentAtomic(world, e, atomic({ kind: 'idle' }, TALK_ATOMIC_ID)),
};
const MARKERS: Record<string, (world: World, e: Entity) => void> = {
  none: () => {},
  yardRoute: (world, e) =>
    world.add(e, YardDeliveryRoute, { flag: e, goodType: PLANK, goal: GOAL, failed: false }),
  wholeYardRoute: (world, e) => {
    routeToYard(world, e);
  },
  unreachableGoals: (world, e) => world.add(e, UnreachableGoals, { entries: [] }),
  unreachableTargets: (world, e) => world.add(e, UnreachableTargets, { entries: [] }),
  garrison: (world, e) => world.add(e, Garrison, { post: e, returnTo: { x: ZERO, y: ZERO } }),
  idleStand: (world, e) => world.add(e, IdleStand, { standing: true }),
  supplyRun: (world, e) => world.add(e, SupplyRun, { site: e, goodType: PLANK, amount: 1 }),
  fleeingSupplyRun: (world, e) => {
    world.add(e, SupplyRun, { site: e, goodType: PLANK, amount: 1 });
    world.add(e, Fleeing, {});
  },
  pickupClaim: (world, e) => world.add(e, PickupClaim, { source: e, goodType: PLANK, amount: 1 }),
  fleeingPickupClaim: (world, e) => {
    world.add(e, PickupClaim, { source: e, goodType: PLANK, amount: 1 });
    world.add(e, Fleeing, {});
  },
  riderSupplyRun: (world, e) => {
    world.add(e, SupplyRun, { site: e, goodType: PLANK, amount: 1 });
    world.add(e, Rider, { vehicle: e, boarding: false, leaving: null });
  },
  familyDutyPickupClaim: (world, e) => {
    world.add(e, PickupClaim, { source: e, goodType: PLANK, amount: 1 });
    world.add(e, FamilyDuty, { duty: true });
  },
  engagement: (world, e) => world.add(e, Engagement, { repathAt: 0 }),
  pastimeChat: (world, e) =>
    world.add(e, Chat, { partner: e, seeker: true, talking: false, speaks: true, kind: 'pastime' }),
  companyChat: (world, e) =>
    world.add(e, Chat, { partner: e, seeker: true, talking: false, speaks: true, kind: 'company' }),
  wedding: (world, e) => world.add(e, Wedding, { partner: e, kissing: false }),
  fleeing: (world, e) => world.add(e, Fleeing, {}),
  farmTask: (world, e) => world.add(e, FarmTask, { farm: e, node: GOAL, sow: false }),
  resting: (world, e) => world.add(e, Resting, { at: e }),
};
describe('idle release contract', () => {
  it('passes by only settlers whose release and wake change nothing, or whose trade runs no ladder', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(16, 8) });
    const { world } = sim;
    const ctx = ctxOf(sim);
    const kinds = new Set<string | null>();
    for (const shelters of [NO_SHELTERS, new Map([[ALARMED, []]]) as ShelterSites]) {
      for (const [state, enter] of Object.entries(STATES)) {
        for (const [marker, mark] of Object.entries(MARKERS)) {
          for (const [idle, jobType] of [false, true].flatMap((i) =>
            [WOODCUTTER, null].map((j) => [i, j] as const),
          )) {
            const e = settlerAt(sim, { jobType, position: positionOfNode(4, 4) });
            world.add(e, Owner, { player: CALM });
            enter(world, e);
            mark(world, e);
            if (idle) world.add(e, IdleStand, { standing: true });
            const release = idleRelease(world, e, ctx.tick);
            kinds.add(release);
            if (release === null) continue;
            const before = world.mutationVersion;
            const planned = releaseStaleIntent(
              world,
              ctx,
              e,
              collectFarmClaims(world),
              collectSupplyTally(world),
              shelters,
              new BattleFront(world, ctx),
            );
            if (!planned) wakeIdle(world, e);
            expect({
              state,
              marker,
              idle,
              jobType,
              planned,
              wrote: world.mutationVersion !== before,
            }).toEqual({
              state,
              marker,
              idle,
              jobType,
              planned: release === 'idle' || release === 'jobless',
              wrote: false,
            });
          }
        }
      }
    }
    expect(kinds).toEqual(new Set([null, 'held', 'travelling', 'jobless', 'idle']));
  });
});
