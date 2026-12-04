import { Building, ownerOf, ownersCompatible, Settler, SettlerProgress } from '../../../components/index.js';
import { contentIndex, type WorkerPost } from '../../../core/content-index.js';
import type { WorkerRefusalReason } from '../../../core/events.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { SystemContext } from '../../context.js';
import { typeAllowed } from '../../progression/availability.js';
import {
  jobEnabled,
  type NeedSubject,
  settlerMeetsNeed,
  workplaceStaffable,
} from '../../progression/index.js';
import { classWeaponGood, isFighterJob, isSoldierJob } from '../../readviews/index.js';
import { assignedWorkers } from '../../stores/assigned-workers.js';
import { buildingWorkerJobs, takesPost, workerPostsOf } from '../../stores/index.js';

/** The settler-side context an openness probe reads: the subject the `needfor*` gate judges. */
export interface OpeningsQuery extends NeedSubject {
  /** Initial map attachments retain their authored trade even before its building technology opens. */
  readonly authored?: boolean;
  /** The weapon good of the armed class the settler is played as, which a class's post takes. */
  readonly weaponGood: number | undefined;
  readonly world: World;
  readonly ctx: SystemContext;
}

/** The {@link OpeningsQuery} of settler `e` as it stands. */
export function openingsQueryOf(
  world: World,
  ctx: SystemContext,
  e: Entity,
  authored = false,
): OpeningsQuery {
  const settler = world.get(e, Settler);
  const progress = world.get(e, SettlerProgress);
  return {
    world,
    ctx,
    ...(authored ? { authored } : {}),
    tribe: settler.tribe,
    owner: ownerOf(world, e),
    experience: progress.experience,
    learned: progress.learned,
    jobType: settler.jobType,
    weaponGood: classWeaponGood(world, ctx.content, e),
  };
}

/** A worker order's outcome at one building: the trade it seats the settler in, or why it seats nobody. */
export type WorkerOpening =
  | { readonly jobType: number }
  | { readonly refused: WorkerRefusalReason; readonly jobType: number | null };

/** The gates a trade passes in {@link workerOpening}'s order; a refusal names the furthest one reached. */
const GATE_RANK: Readonly<Record<WorkerRefusalReason | 'garrison', number>> = {
  notOffered: 0,
  full: 1,
  garrison: 2,
  locked: 3,
  experience: 4,
};

/**
 * Select the first offered, understaffed trade the worker qualifies for. Catalogs with explicit house
 * requirements separate construction discovery from staffing; a newly chosen trade must be known to
 * the player. Initial authored attachments and workers retaining their current trade keep their seats.
 * Foundation staffing and an upgrade's base-tier slot cap are authored approximations. Original
 * behavior: a building takes workers of any tribe on its side; only the trade is gated, by the
 * settler's own tribe.
 */
export function openWorkerJobFromList(
  query: OpeningsQuery,
  building: Entity,
  jobPriority: readonly number[],
): number | null {
  const opening = workerOpening(query, building, jobPriority);
  return 'refused' in opening ? null : opening.jobType;
}

/** {@link openWorkerJobFromList} with the reason it seats nobody, read off the gate that refused. */
export function workerOpening(
  query: OpeningsQuery,
  building: Entity,
  jobPriority: readonly number[],
): WorkerOpening {
  const { world, ctx, tribe } = query;
  const b = world.tryGet(building, Building);
  // Another player's workplace offers this settler nothing.
  if (b === undefined || !ownersCompatible(query.owner, ownerOf(world, building))) {
    return { refused: 'notOffered', jobType: null };
  }
  if (!query.authored && !workplaceStaffable(world, ctx, ownerOf(world, building), tribe, b.buildingType))
    return { refused: 'locked', jobType: null };
  const offered = buildingWorkerJobs(world, ctx, building);
  // Under a technology table the trade is the gate a workplace's post reads, not the house.
  const tradeGated = contentIndex(ctx.content).tribes.get(tribe)?.technology !== undefined;
  let refused: WorkerRefusalReason = 'notOffered';
  let refusedJob: number | null = null;
  let reached = -1;
  const refuse = (gate: keyof typeof GATE_RANK, jobType: number): void => {
    if (GATE_RANK[gate] <= reached) return;
    reached = GATE_RANK[gate];
    refused = gate === 'garrison' ? 'notOffered' : gate;
    refusedJob = gate === 'garrison' ? null : jobType;
  };
  const posts = workerPostsOf(ctx.content, b.buildingType);
  for (const jobType of jobPriority) {
    if (!offered.has(jobType)) continue;
    // A class's post takes only a man of that class; any other trade's, a man without one.
    const post = posts.find((each) => takesPost(each, jobType, query.weaponGood));
    if (post === undefined) {
      refuse('garrison', jobType);
      continue;
    }
    if (!postUnderstaffed(query, building, post)) {
      refuse('full', jobType);
      continue;
    }
    if (!garrisonPostOpenTo(query, post)) {
      refuse('garrison', jobType);
      continue;
    }
    const alreadyHoldsTrade = query.jobType === jobType;
    if (
      tradeGated &&
      !query.authored &&
      !alreadyHoldsTrade &&
      !jobEnabled(world, ctx, query.owner, tribe, jobType)
    ) {
      refuse('locked', jobType);
      continue;
    }
    // A settler already in the trade keeps its post, earned or not: a map places tradesmen with no XP.
    if (!alreadyHoldsTrade && !settlerMeetsNeed(world, ctx, query, 'job', jobType)) {
      // The need gate also reads the map's permission table, which is a lock rather than experience.
      refuse(typeAllowed(world, ctx, query.owner, tribe, 'job', jobType) ? 'experience' : 'locked', jobType);
      continue;
    }
    return { jobType };
  }
  return { refused, jobType: refusedJob };
}

/**
 * Whether a garrison post admits the querying settler. A fighter's post - the towers' `logicworker 40 3` /
 * `41 3` short/long-bow posts, a soldier's with his bow - is manned, not trained into: it takes only a
 * settler who already fights with exactly that weapon ({@link takesPost}), since taking up a weapon good is
 * what sets a soldier's class. A soldier likewise takes no post but his own trade's: any other trade would
 * disarm him (`applyTradeChange`). Authored: the readable data says only that the posts exist, not who
 * may take one.
 */
function garrisonPostOpenTo(query: OpeningsQuery, post: WorkerPost): boolean {
  const { content } = query.ctx;
  if (isSoldierJob(content, query.jobType)) return query.jobType === post.jobType;
  return !isFighterJob(content, post.jobType) || query.jobType === post.jobType;
}

/**
 * Whether `post` has an unfilled place at this specific `building`. The head-count is per-building rather
 * than tribe-wide, so two same-type workplaces each fill their own posts independently.
 */
function postUnderstaffed(query: OpeningsQuery, building: Entity, post: WorkerPost): boolean {
  const { world, ctx } = query;
  let held = 0;
  for (const e of assignedWorkers(world, building)) {
    const jobType = world.tryGet(e, Settler)?.jobType ?? null;
    if (takesPost(post, jobType, classWeaponGood(world, ctx.content, e))) held++;
  }
  return held < post.count;
}
