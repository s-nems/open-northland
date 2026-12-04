import {
  addCurrentAtomic,
  Production,
  removeCurrentAtomic,
  workClockTicks,
} from '../../../../../components/index.js';
import type { Entity, World } from '../../../../../ecs/world.js';
import type { SystemContext } from '../../../../context.js';
import { productionAssignmentsInto } from '../../../../economy/production/assignments.js';
import { religionAllowsAtomic } from '../../../../lifecycle/needs/religion.js';
import { clipClockAt, resolvedAtomicLength } from '../../../../readviews/animations.js';
import { settlerIdentity } from '../../../../readviews/index.js';
import { productionAtomic } from '../../../../readviews/production-atomic.js';
import { presentOperatorsInto, type StaffedScratch } from '../../../../stores/index.js';

/**
 * Show the batch production gives this operator, its own first, else one left open to it. An empty
 * religion reserve may leave it unassigned or let it work a later, free product.
 *
 * The batch is the clip's clock: the operator's clip plays once over it, at its own length when the batch
 * lasts exactly that, else stretched or compressed to fit, as a paced batch or one a colleague with
 * another clip started is.
 */
export function startCraftAtomic(world: World, ctx: SystemContext, e: Entity, workplace: Entity): void {
  removeCurrentAtomic(world, e);
  const staffing = presentOperatorsInto(world, ctx, workplace, crewScratch);
  if (staffing.kind === 'unstaffed') return;
  // The planner runs ahead of production, so a batch's clock reads as the previous tick left it.
  const batchTick = ctx.tick - 1;
  const batch = productionAssignmentsInto(world, ctx, workplace, staffing.operators, batchScratch, batchTick)[
    staffing.operators.indexOf(e)
  ];
  const cycle = batch === undefined ? undefined : world.tryGet(workplace, Production)?.cycles[batch];
  if (cycle === undefined) return;
  const atomicId = productionAtomic(ctx.content, settlerIdentity(world, ctx.content, e), cycle.goodType);
  const elapsed = workClockTicks(cycle, batchTick);
  if (atomicId === undefined || !religionAllowsAtomic(world, ctx, e, atomicId, clipClockAt(cycle, elapsed)))
    return;
  const duration = Math.max(1, cycle.duration);
  const clipTicks = resolvedAtomicLength(ctx.content, settlerIdentity(world, ctx.content, e), atomicId);
  addCurrentAtomic(
    world,
    e,
    {
      atomicId,
      duration,
      ...(clipTicks === undefined || clipTicks === duration ? {} : { clipTicks }),
      effect: { kind: 'produce', recipeOutput: cycle.goodType },
      targetEntity: workplace,
      targetTile: null,
    },
    Math.min(elapsed, duration),
  );
}

// The crew and assignment lists one call reads and drops; no call nests another.
const crewScratch: StaffedScratch = { kind: 'staffed', operators: [] };
const batchScratch: number[] = [];
