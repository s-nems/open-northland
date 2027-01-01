import type { ContentSet, JobType } from '@open-northland/data';
import { Settler } from '../../components/index.js';
import {
  type FighterJobs,
  type FighterRow,
  fighterJobs,
  isCarrierJobId,
  isTraderJobId,
  jobRoleOfId,
} from '../../core/content-index/jobs.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import { playedIdentity } from './people/played-identity.js';
import { atomicSpendsReligion } from './religion.js';

/**
 * A job of the soldier's or the hero's profession, whose whole role is combat: the profession's own job or
 * one a person of it is played as ({@link fighterJobs}). A weapon-carrying scout or hunter is not one, and
 * neither is a jobless settler.
 */
export function isFighterJob(content: ContentSet, jobType: number | null): boolean {
  return isSoldierJob(content, jobType) || isHeroJob(content, jobType);
}

/** The trained half of {@link isFighterJob}, kept apart from heroes because they feed different XP tracks. */
export function isSoldierJob(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).soldierJobs.has(jobType);
}

/** The soldier's profession, which a barracks drill enlists a trained settler into; null for a content
 *  without one. */
export function soldierProfession(content: ContentSet): number | null {
  return contentIndex(content).soldierProfession;
}

/** The named mission elites, the untrained half of {@link isFighterJob}. */
export function isHeroJob(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).heroJobs.has(jobType);
}

const lowestJobs = new WeakMap<ReadonlySet<number>, number | null>();

/** The canonical pick over a role's job set, so set iteration order never decides the answer. Kept per
 *  set, which a content index builds once. */
function lowestJobOf(jobs: ReadonlySet<number>): number | null {
  const held = lowestJobs.get(jobs);
  if (held !== undefined) return held;
  let lowest: number | null = null;
  for (const jobType of jobs) {
    if (lowest === null || jobType < lowest) lowest = jobType;
  }
  lowestJobs.set(jobs, lowest);
  return lowest;
}

/** A content's job rows as a caller without the content holds them, the raw served IR's included. */
export type JobRows = readonly {
  readonly typeId?: number | undefined;
  readonly id?: string | undefined;
  readonly baseJob?: number | undefined;
  readonly plays?: JobType['plays'];
}[];

const fightersByRows = new WeakMap<JobRows, FighterJobs>();

/** {@link fighterJobs} of a content's job rows, for a caller holding the rows rather than the content. */
function fightersOfRows(jobs: JobRows): FighterJobs {
  let held = fightersByRows.get(jobs);
  if (held === undefined) {
    const byTypeId = new Map<number, FighterRow>();
    for (const { typeId, id, baseJob, plays } of jobs) {
      if (typeId !== undefined && id !== undefined && !byTypeId.has(typeId))
        byTypeId.set(typeId, { id, baseJob, ...(plays === undefined ? {} : { plays }) });
    }
    held = fighterJobs(byTypeId);
    fightersByRows.set(jobs, held);
  }
  return held;
}

/** {@link isFighterJob} for a caller holding a content's job rows rather than the content. */
export function isFighterJobOfRows(jobs: JobRows, jobType: number | null): boolean {
  if (jobType === null) return false;
  const fighters = fightersOfRows(jobs);
  return fighters.soldier.has(jobType) || fighters.hero.has(jobType);
}

/** {@link isSoldierJob} for a caller holding a content's job rows rather than the content. */
export function isSoldierJobOfRows(jobs: JobRows, jobType: number | null): boolean {
  return jobType !== null && fightersOfRows(jobs).soldier.has(jobType);
}

/**
 * Whether a grown man's trade loads and unloads a vehicle he rides: every trade but the soldier's,
 * hero's, scout's and druid's (owner's choice; the original loads with its carriers only).
 */
export function isLoaderJob(content: ContentSet, jobType: number | null): boolean {
  const job = jobType === null ? undefined : contentIndex(content).jobs.get(jobType);
  return job !== undefined && !isFighterJob(content, jobType) && loadsByRole(job.id);
}

/** {@link isLoaderJob} for a caller holding a content's job rows rather than the content. */
export function isLoaderJobOfRows(jobs: JobRows, jobType: number | null): boolean {
  const id = jobType === null ? undefined : jobs.find((job) => job.typeId === jobType)?.id;
  return id !== undefined && !isFighterJobOfRows(jobs, jobType) && loadsByRole(id);
}

function loadsByRole(jobId: string): boolean {
  const role = jobRoleOfId(jobId);
  return role !== 'scout' && role !== 'druid';
}

/** {@link isHeroJob} for a caller holding a content's job rows rather than the content. */
export function isHeroJobOfRows(jobs: JobRows, jobType: number | null): boolean {
  return jobType !== null && fightersOfRows(jobs).hero.has(jobType);
}

const religiousJobs = new WeakMap<ContentSet, Map<number, boolean>>();

/** Authored religion need, extended deliberately to trades whose allowed actions spend it. */
export function jobNeedsReligion(content: ContentSet, jobType: number | null): boolean {
  if (jobType === null) return false;
  let jobs = religiousJobs.get(content);
  if (jobs === undefined) {
    jobs = new Map();
    religiousJobs.set(content, jobs);
  }
  const cached = jobs.get(jobType);
  if (cached !== undefined) return cached;
  const index = contentIndex(content);
  const needs =
    index.jobs.get(jobType)?.needsReligion === true ||
    content.tribes.some((tribe) =>
      [...(index.atomicsByJob.get(jobType) ?? [])].some((atomic) =>
        atomicSpendsReligion(content, playedIdentity(tribe.typeId, jobType), atomic),
      ),
    );
  jobs.set(jobType, needs);
  return needs;
}

/**
 * Whether the trade never goes home (`jobtypes.ini` `ignoresHomeHouseFlag`: trader, scout, every soldier
 * and hero), so nothing it spends out in the field is halved for being spent there.
 */
export function jobIgnoresHomeHouse(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).jobs.get(jobType)?.ignoresHomeHouse === true;
}

/**
 * Whether the player sets what the trade makes or gathers (`jobtypes.ini` `userCanChangeProductionFlag`;
 * the hunter's is 0, so it takes every good of every kill). A record without the flag reads as
 * changeable. The production counters of a trade that cannot change them never apply.
 */
export function jobChangesProduction(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).jobs.get(jobType)?.changesProduction !== false;
}

/** Whether the trade works only through a workplace ({@link JobType} `needsWorkHouse`); a record without
 *  the flag reads as free to work without one. */
export function jobNeedsWorkHouse(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).jobs.get(jobType)?.needsWorkHouse === true;
}

/** The transport trade, for a caller holding a job row rather than the content. */
export function isCarrierJobRow(job: Pick<JobType, 'id'>): boolean {
  return isCarrierJobId(job.id);
}

/** The land trader, which runs a trade route instead of a workplace craft. */
export function isTraderJob(content: ContentSet, jobType: number | null): boolean {
  const job = jobType === null ? undefined : contentIndex(content).jobs.get(jobType);
  return job !== undefined && isTraderJobId(job.id);
}

/** A settler of the land trader's trade. */
export function isTrader(world: World, content: ContentSet, settler: Entity): boolean {
  return isTraderJob(content, world.tryGet(settler, Settler)?.jobType ?? null);
}

/** The non-combat explorer that erects signposts. */
export function isScoutJob(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).scoutJobs.has(jobType);
}

/**
 * The civilization job that hunts game. Every tribe's hunter binds the same attack atomic
 * (`setatomic <hunter> 81 "..._hunter_attack"` in `tribetypes.ini`), so its strike reuses the combat path.
 */
export function isHunterJob(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).hunterJobs.has(jobType);
}

/** The wandering priest, which the original routes like a scout rather than through its signposts. */
export function isDruidJob(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).druidJobs.has(jobType);
}

/** The lowest scout trade the content declares, or null when it declares none. */
export function scoutJobType(content: ContentSet): number | null {
  return lowestJobOf(contentIndex(content).scoutJobs);
}

/** The hunter twin of {@link scoutJobType}. */
export function hunterJobType(content: ContentSet): number | null {
  return lowestJobOf(contentIndex(content).hunterJobs);
}

/** Whether `jobType` is the fisher's, who fishes from the shore. */
export function isFisherJob(content: ContentSet, jobType: number | null): boolean {
  return jobType !== null && contentIndex(content).jobs.get(jobType)?.id === 'fisher';
}
