import {
  BuildMode,
  Female,
  JobAssignment,
  Militia,
  Rider,
  TrainingOrder,
} from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { SystemContext } from '../../context.js';
import { heldGatherGood } from '../../economy/gather-goods.js';
import { liveWorkFlag } from '../../economy/work-flag.js';
import { isAdultSettler } from '../../family/eligibility.js';
import {
  heldJobOf,
  isFighter,
  isFighterJob,
  isFisherJob,
  isScoutJob,
  isTraderJob,
} from '../../readviews/index.js';
import { jobCanBuild } from '../../settlers/atomics/start.js';
import { jobAtomics } from '../../settlers/targets/index.js';
import { pinnedTraderOf } from '../../vehicles/crew.js';
import { homeSettlers } from '../home-roster.js';
import { byExperience, trackExperience } from './experience.js';

/** Default number of existing collect-anything workers kept at their flags. Authored. */
export const GENERIC_COLLECTOR_TARGET = 2;

/** The staffing target needed by classification; selecting wanted goods belongs to the caller. */
export interface CollectorTarget {
  readonly good: { readonly typeId: number };
  readonly harvestAtomic: number;
  readonly target: number;
}

export interface Workforce {
  /** The spare men the phases draw from, in deterministic classification order. */
  readonly pool: Entity[];
  /** Flag gatherers per good, most experienced first and capped at the good's target; extras fall to
   *  `pool`. The phases push their own hires in, so within-decision counts stay honest before the
   *  commands apply. */
  readonly collectorsByGood: Map<number, Entity[]>;
  /** Collect-anything gatherers (a live flag with no good filter), capped at the decision's generic
   *  target. */
  readonly genericCollectors: Entity[];
  /** The flag fishers, kept at their water; the fisher module alone re-plants or retires them. */
  readonly fishers: Entity[];
  readonly scouts: Entity[];
  /** The builders on a road run, whom the road crew alone posts ({@link allocateRoadCrew}); they rejoin
   *  the pool when the run ends. */
  readonly roadsters: Entity[];
}

/** The lowest builder-trade job in content, or null when the content has no builder. */
export function builderJobOf(ctx: SystemContext): number | null {
  let best: number | null = null;
  for (let i = 0; i < ctx.content.jobs.length; i++) {
    const job = ctx.content.jobs[i];
    if (job === undefined) continue;
    if (!jobCanBuild(ctx.content, job.typeId)) continue;
    if (best === null || job.typeId < best) best = job.typeId;
  }
  return best;
}

/** The seat's settlers who are not fighters, women and children included. */
export function civilianCount(world: World, ctx: SystemContext, player: number): number {
  let civilians = 0;
  const settlers = homeSettlers(world, ctx, player);
  for (let i = 0; i < settlers.length; i++) {
    const e = settlers[i] as Entity;
    if (!isFighter(world, ctx.content, e)) civilians++;
  }
  return civilians;
}

/** Whether the settler is labour the allocator may move: an adult man, neither a fighter, a trader nor a
 *  pinned trade ship's helper, and not committed to a drill or the militia. A monster is weighed as the
 *  job its species is played as; the trade change the allocator then orders is refused, as it holds none. */
export function isAllocatableMan(world: World, ctx: SystemContext, e: Entity): boolean {
  if (world.has(e, Female) || !isAdultSettler(world, e)) return false;
  const job = heldJobOf(world, ctx.content, e);
  if (isFighterJob(ctx.content, job) || isTraderJob(ctx.content, job)) return false;
  const ship = world.tryGet(e, Rider)?.vehicle;
  if (ship !== undefined && pinnedTraderOf(world, ship) !== null) return false;
  return !world.has(e, TrainingOrder) && !world.has(e, Militia);
}

/**
 * Classify the seat's adult men: employed workers, builders on a road or wall run, the collectors of each
 * wanted good up to its target, the generic collectors, the fishers and the scouts are recognized in
 * place; everyone else lands in the spare pool.
 * A good's holders are ranked most experienced first on its `(job, good)` track, ascending id on ties,
 * before the target caps them, so an over-target good hands back its greenest gatherers.
 */
export function classifyWorkforce(
  world: World,
  ctx: SystemContext,
  player: number,
  wanted: readonly CollectorTarget[],
  genericTarget = GENERIC_COLLECTOR_TARGET,
): Workforce {
  const index = contentIndex(ctx.content);
  // The pool candidates in the canonical settler walk, flag holders included until their cap is known.
  const spares: Entity[] = [];
  const collectorsByGood = new Map<number, Entity[]>();
  const targets = new Map<number, number>();
  const genericCollectors: Entity[] = [];
  const fishers: Entity[] = [];
  const scouts: Entity[] = [];
  const roadsters: Entity[] = [];
  const settlers = homeSettlers(world, ctx, player);
  for (let i = 0; i < settlers.length; i++) {
    const e = settlers[i] as Entity;
    if (!isAllocatableMan(world, ctx, e)) continue;
    const job = heldJobOf(world, ctx.content, e);
    if (world.has(e, JobAssignment)) continue; // staffing a building - keep the post
    const mode = world.tryGet(e, BuildMode)?.kind;
    if (mode !== undefined) {
      if (mode === 'roads') roadsters.push(e);
      continue; // on a road or wall run - the run's end hands him back
    }
    if (isScoutJob(ctx.content, job)) {
      scouts.push(e);
      continue;
    }
    if (isFisherJob(ctx.content, job)) {
      fishers.push(e);
      continue;
    }
    const flag = job === null ? undefined : liveWorkFlag(world, e);
    const goodType = flag === undefined ? undefined : heldGatherGood(world, ctx, e);
    if (
      job !== null &&
      flag !== undefined &&
      goodType === undefined &&
      index.harvestJobs.has(job) &&
      genericCollectors.length < genericTarget
    ) {
      genericCollectors.push(e);
      continue;
    }
    spares.push(e);
    if (job === null || goodType === undefined) continue;
    const want = wanted.find((w) => w.good.typeId === goodType && jobAtomics(ctx, job).has(w.harvestAtomic));
    if (want === undefined) continue;
    targets.set(goodType, want.target);
    const holders = collectorsByGood.get(goodType);
    if (holders === undefined) collectorsByGood.set(goodType, [e]);
    else holders.push(e);
  }
  const kept = new Set<Entity>();
  for (const [goodType, holders] of collectorsByGood) {
    const onGood = (e: Entity): number => {
      const job = heldJobOf(world, ctx.content, e);
      return job === null ? 0 : trackExperience(world, ctx, e, job, goodType);
    };
    byExperience(holders, onGood).splice(targets.get(goodType) ?? 0);
    if (holders.length === 0) collectorsByGood.delete(goodType);
    for (let i = 0; i < holders.length; i++) {
      const e = holders[i] as Entity;
      kept.add(e);
    }
  }
  const pool = spares.filter((e) => !kept.has(e));
  return { pool, collectorsByGood, genericCollectors, fishers, scouts, roadsters };
}

/**
 * The spare pool one decision draws from, tracking which men are already claimed so two phases never
 * post the same settler. A pick is the first unclaimed qualifying member in classification order, or with
 * a `rank` the highest-ranked one; a `prefer`red member beats an unpreferred one of equal rank, and the
 * first in that order wins any remaining tie, so it is deterministic either way.
 */
export class SpareForce {
  private readonly used = new Set<Entity>();
  constructor(private readonly pool: readonly Entity[]) {}

  take(
    qualifies?: (e: Entity) => boolean,
    rank?: (e: Entity) => number,
    prefer?: (e: Entity) => boolean,
  ): Entity | null {
    let spare: Entity | null = null;
    let best = Number.NEGATIVE_INFINITY;
    let preferred = false;
    for (const e of this.pool) {
      if (this.used.has(e) || (qualifies !== undefined && !qualifies(e))) continue;
      const score = rank === undefined ? 0 : rank(e);
      if (score < best || (score === best && (preferred || prefer === undefined))) continue;
      const liked = prefer?.(e) ?? false;
      if (score === best && !liked) continue;
      spare = e;
      best = score;
      preferred = liked;
      if (rank === undefined && (prefer === undefined || liked)) break;
    }
    if (spare !== null) this.used.add(spare);
    return spare;
  }

  /** Whether a `take` with the same test would find someone, without claiming him: a caller pays a
   *  spot search only for a man it can post. */
  any(qualifies?: (e: Entity) => boolean): boolean {
    for (const e of this.pool) {
      if (!this.used.has(e) && (qualifies === undefined || qualifies(e))) return true;
    }
    return false;
  }

  remaining(): Entity[] {
    return this.pool.filter((e) => !this.used.has(e));
  }
}
