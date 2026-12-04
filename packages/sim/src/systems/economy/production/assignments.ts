import {
  JobAssignment,
  needsEnabled,
  Production,
  type ProductionCycle,
  Settler,
  SettlerNeeds,
  workClockTicks,
} from '../../../components/index.js';
import { ONE } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { SystemContext } from '../../context.js';
import { religionAllowsClip } from '../../lifecycle/needs/religion.js';
import { emptyNeedSubject, needSubjectInto, settlerMeetsNeed } from '../../progression/index.js';
import { atomicClip, clipClockAt } from '../../readviews/animations.js';
import { settlerIdentity } from '../../readviews/index.js';
import { productionAtomic } from '../../readviews/production-atomic.js';
import { clipSpendsReligion } from '../../readviews/religion.js';
import { isWorkplaceOperator } from '../../stores/operators.js';

/** The assignment of a present operator no batch is executable for. */
export const FREE_SEAT = -1;

/** What an assignment read: set when a claim met an empty religion reserve, whose answer reads state
 *  the production pass does not watch. */
export interface ClaimProbe {
  emptyReserve: boolean;
}

/**
 * The batch each present operator works ({@link claimInto}), or {@link FREE_SEAT}. A suspended batch
 * retains its paid materials and progress without blocking a different product or a replenished coworker.
 * `batchTick` is the tick the batches' clocks are read at: the current tick once production advanced them
 * and at a settled read, the previous one ahead of that in the schedule.
 */
export function productionAssignments(
  world: World,
  ctx: SystemContext,
  building: Entity,
  operators: readonly Entity[],
  batchTick: number,
): number[] {
  return productionAssignmentsInto(world, ctx, building, operators, [], batchTick);
}

/**
 * {@link productionAssignments} written over `out`, so a per-tick caller can reuse one list. Written by
 * index rather than emptied first: an emptied array drops its storage, so each pass would allocate it
 * again; an empty `operators` still answers, at that cost.
 */
export function productionAssignmentsInto(
  world: World,
  ctx: SystemContext,
  building: Entity,
  operators: readonly Entity[],
  out: number[],
  batchTick: number,
  probe?: ClaimProbe,
): number[] {
  const cycles = world.tryGet(building, Production)?.cycles ?? NO_CYCLES;
  for (let i = 0; i < operators.length; i++) {
    out[i] = claimInto(world, ctx, building, cycles, operators[i] as Entity, out, i, batchTick, probe);
  }
  if (out.length !== operators.length) out.length = operators.length;
  return out;
}

/** The batch of `cycles` that `operator` works and none of the first `taken` entries of `claims` holds: its
 *  own oldest it may craft, else the oldest one {@link leftOpenTo} it. */
function claimInto(
  world: World,
  ctx: SystemContext,
  building: Entity,
  cycles: readonly Readonly<ProductionCycle>[],
  operator: Entity,
  claims: readonly number[],
  taken: number,
  batchTick: number,
  probe?: ClaimProbe,
): number {
  for (let sweep = OWN_SWEEP; sweep <= OPEN_SWEEP; sweep++) {
    const open = sweep === OPEN_SWEEP;
    for (let index = 0; index < cycles.length; index++) {
      const cycle = cycles[index];
      if (
        cycle === undefined ||
        heldBy(claims, taken, index) ||
        !worksBatch(world, ctx, building, operator, cycle, open, batchTick, probe)
      )
        continue;
      return index;
    }
  }
  return FREE_SEAT;
}

function heldBy(claims: readonly number[], taken: number, index: number): boolean {
  for (let i = 0; i < taken; i++) if (claims[i] === index) return true;
  return false;
}

const NO_CYCLES: readonly Readonly<ProductionCycle>[] = [];
const NO_CLAIMS: readonly number[] = [];

/** The two sweeps an operator makes over a workplace's batches: its own first, then the ones left open. */
const OWN_SWEEP = 0;
const OPEN_SWEEP = 1;

/** Claim the batch `operator` works ({@link claimInto}) for a production or planner pass. */
export function claimProductionCycle(
  world: World,
  ctx: SystemContext,
  building: Entity,
  operator: Entity,
  claimed: Set<number>,
  batchTick: number,
): number {
  const cycles = world.tryGet(building, Production)?.cycles ?? NO_CYCLES;
  for (let sweep = OWN_SWEEP; sweep <= OPEN_SWEEP; sweep++) {
    const open = sweep === OPEN_SWEEP;
    for (let index = 0; index < cycles.length; index++) {
      const cycle = cycles[index];
      if (
        cycle === undefined ||
        claimed.has(index) ||
        !worksBatch(world, ctx, building, operator, cycle, open, batchTick)
      )
        continue;
      claimed.add(index);
      return index;
    }
  }
  return FREE_SEAT;
}

/** The batch `operator` works at `building` while no colleague holds one ({@link claimInto}). */
export function batchWorkedBy(
  world: World,
  ctx: SystemContext,
  building: Entity,
  operator: Entity,
  batchTick: number,
): Readonly<ProductionCycle> | undefined {
  const cycles = world.tryGet(building, Production)?.cycles ?? NO_CYCLES;
  return cycles[claimInto(world, ctx, building, cycles, operator, NO_CLAIMS, 0, batchTick)];
}

/** Whether `operator` works `cycle` now that its religion allows the craft: one of its own, or on the `open`
 *  sweep one {@link leftOpenTo} it. */
function worksBatch(
  world: World,
  ctx: SystemContext,
  building: Entity,
  operator: Entity,
  cycle: Readonly<ProductionCycle>,
  open: boolean,
  batchTick: number,
  probe?: ClaimProbe,
): boolean {
  const own = cycle.operator === operator;
  if (open ? own || !leftOpenTo(world, ctx, building, operator, cycle, batchTick, probe) : !own) return false;
  return mayCraft(world, ctx, operator, cycle, batchTick, probe);
}

/**
 * Whether `operator` may take over a colleague's `cycle`. One whose operator left `building`, or an
 * anonymous one, is anyone's, so its paid inputs are not lost. One whose operator still works here but may
 * not craft it now passes only to a colleague whose trade has earned that ware, whatever it was set to make.
 */
function leftOpenTo(
  world: World,
  ctx: SystemContext,
  building: Entity,
  operator: Entity,
  cycle: Readonly<ProductionCycle>,
  batchTick: number,
  probe?: ClaimProbe,
): boolean {
  const owner = cycle.operator;
  if (owner === null || !worksAt(world, ctx, building, owner)) return true;
  if (mayCraft(world, ctx, owner, cycle, batchTick, probe)) return false;
  return settlerMeetsNeed(
    world,
    ctx,
    needSubjectInto(world, operator, subjectScratch),
    'good',
    cycle.goodType,
  );
}

/** The need subject {@link leftOpenTo} reads, rewritten per call. */
const subjectScratch = emptyNeedSubject();

/** Whether `operator`'s religion lets it advance `cycle` now, as {@link religionAllowsAtomic} answers: a
 *  clip with no spend left and a reserve not yet empty always may. */
function mayCraft(
  world: World,
  ctx: SystemContext,
  operator: Entity,
  cycle: Readonly<ProductionCycle>,
  batchTick: number,
  probe?: ClaimProbe,
): boolean {
  const settler = settlerIdentity(world, ctx.content, operator);
  const atomic = productionAtomic(ctx.content, settler, cycle.goodType);
  if (atomic === undefined) return true;
  const clip = atomicClip(ctx.content, settler, atomic);
  // The craft clip's ticks the batch has paid for, on the clip's own clock.
  const worked = clipClockAt(cycle, workClockTicks(cycle, batchTick));
  if (!clipSpendsReligion(clip, worked)) return true;
  if ((world.tryGet(operator, SettlerNeeds)?.piety ?? 0) < ONE) return true;
  if (probe !== undefined) probe.emptyReserve = true;
  return !needsEnabled(world) || religionAllowsClip(world, ctx, operator, settler, clip, worked);
}

/** Whether `operator` is still posted to `building` in one of its operator trades. */
function worksAt(world: World, ctx: SystemContext, building: Entity, operator: Entity): boolean {
  if (world.tryGet(operator, JobAssignment)?.workplace !== building) return false;
  const jobType = world.tryGet(operator, Settler)?.jobType;
  return jobType !== null && jobType !== undefined && isWorkplaceOperator(world, ctx, building, jobType);
}
