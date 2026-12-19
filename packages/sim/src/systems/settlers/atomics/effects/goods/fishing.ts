import {
  AtomicClock,
  Carrying,
  type CurrentAtomic,
  FishSwarm,
  ownerOf,
  Position,
  paceAtomic,
  recordGoods,
  recordWorkerOutput,
  spendProductionCount,
} from '../../../../../components/index.js';
import type { Entity, World } from '../../../../../ecs/world.js';
import type { SystemContext } from '../../../../context.js';
import {
  FISH_CAST_ATOMIC,
  FISH_CAUGHT_ATOMIC,
  FISH_FAILED_ATOMIC,
  takeFishNear,
} from '../../../../economy/fish.js';
import { strokeWearsTool } from '../../../../economy/work-slowdown.js';
import { wearWornTool } from '../../../../equipment/index.js';
import { grantWorkExperience } from '../../../../progression/index.js';
import { atomicDuration } from '../../../../readviews/animations.js';
import { edibleGoodFormOf } from '../../../../readviews/food.js';
import { settlerIdentity } from '../../../../readviews/index.js';
import { CATCH_SIGHT_NODES, exploreAround } from '../../../../vision/index.js';

type RunningAtomic = NonNullable<(typeof CurrentAtomic)['__value']>;
type FishingEffect = Extract<RunningAtomic['effect'], { kind: 'fish' }>;

/** Units one catch puts in the fisher's hands. */
const CATCH_UNITS = 1;

/**
 * Advance cast -> failed retry -> cast, then finish on the caught/failed result clip. Original
 * behavior: atomics 36/38 on each retry, then 37 on success.
 */
export function advanceFishingAtomic(
  world: World,
  ctx: SystemContext,
  fisher: Entity,
  atomic: RunningAtomic,
  effect: FishingEffect,
): boolean {
  if (effect.phase === 'result') return false;
  // A cast wears the rod's tool, hit or miss; under the work slowdown one cast in N does.
  if (effect.phase === 'cast' && strokeWearsTool(world, effect.repeatsLeft)) wearWornTool(world, ctx, fisher);
  if (effect.phase === 'retry') {
    transition(world, ctx, fisher, atomic, FISH_CAST_ATOMIC, {
      ...effect,
      phase: 'cast',
    });
    return true;
  }
  if (effect.repeatsLeft > 1) {
    transition(world, ctx, fisher, atomic, FISH_FAILED_ATOMIC, {
      ...effect,
      repeatsLeft: effect.repeatsLeft - 1,
      phase: 'retry',
    });
    return true;
  }

  const swarm = world.tryGet(effect.swarm, FishSwarm);
  const waterContinent = ctx.terrain?.waterContinents?.[effect.water] ?? swarm?.continent;
  const caughtFrom =
    waterContinent !== undefined && ctx.terrain !== undefined && !world.has(fisher, Carrying)
      ? takeFishNear(world, ctx.terrain, effect.water, waterContinent)
      : null;
  const caught = caughtFrom !== null;
  if (caught) {
    // The original catch puts good 16 (`food_simple`) in the fisher's hands, while the raw fish
    // id remains the work/experience specialization and the counter the catch spends. Resolve by slug so
    // modded numeric ids stay valid.
    const catchGood = edibleGoodFormOf(ctx.content, effect.goodType);
    world.add(fisher, Carrying, { goodType: catchGood, amount: CATCH_UNITS });
    recordGoods(world, ownerOf(world, fisher), 'goodsProduced', catchGood, CATCH_UNITS);
    recordWorkerOutput(world, fisher, ctx.tick, catchGood, CATCH_UNITS);
    grantWorkExperience(world, ctx, fisher, effect.goodType, 1);
    spendProductionCount(world, fisher, effect.goodType, CATCH_UNITS);
    // Original behavior: a catch explores around the swarm it came from.
    const swarmAt = world.tryGet(caughtFrom, Position);
    if (swarmAt !== undefined)
      exploreAround(world, ctx.fog, ownerOf(world, fisher), swarmAt, CATCH_SIGHT_NODES);
  }
  transition(world, ctx, fisher, atomic, caught ? FISH_CAUGHT_ATOMIC : FISH_FAILED_ATOMIC, {
    ...effect,
    phase: 'result',
  });
  return true;
}

function transition(
  world: World,
  ctx: SystemContext,
  fisher: Entity,
  atomic: RunningAtomic,
  atomicId: number,
  effect: FishingEffect,
): void {
  const settler = settlerIdentity(world, ctx.content, fisher);
  atomic.atomicId = atomicId;
  world.add(fisher, AtomicClock, { startedAt: ctx.tick });
  atomic.duration = atomicDuration(ctx.content, settler, atomicId);
  atomic.clipTicks = undefined;
  atomic.effect = effect;
  paceAtomic(world, fisher, atomic);
}
