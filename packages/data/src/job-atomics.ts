import { firstByTypeId } from './lookup.js';
import type { JobType } from './schema/index.js';

const EMPTY: ReadonlySet<number> = new Set<number>();

/** The fields of a job row its atomics resolve from. */
export type JobAtomicsRow = Pick<JobType, 'typeId' | 'baseJob' | 'allowedAtomics' | 'forbiddenAtomics'>;

/** Memo keyed on the job table itself: a `ContentSet`'s `jobs` array is stable across callers. */
const CACHE = new WeakMap<readonly JobAtomicsRow[], ReadonlyMap<number, ReadonlySet<number>>>();
const BASE_JOBS = new WeakMap<readonly JobAtomicsRow[], ReadonlyMap<number, number>>();

/**
 * Per job typeId: every atomic id the job may run - its `baseJob` chain resolved, plus its own
 * `allowedAtomics`, minus its own `forbiddenAtomics`. A base job absent from `jobs` contributes
 * nothing and a cycle stops at the repeated job; `validateCrossReferences` rejects both at load.
 */
export function resolveJobAtomics(jobs: readonly JobAtomicsRow[]): ReadonlyMap<number, ReadonlySet<number>> {
  const cached = CACHE.get(jobs);
  if (cached !== undefined) return cached;

  const byTypeId = firstByTypeId(jobs);
  const resolved = new Map<number, ReadonlySet<number>>();
  const resolving = new Set<number>();
  const resolve = (typeId: number): ReadonlySet<number> => {
    const done = resolved.get(typeId);
    if (done !== undefined) return done;
    const job = byTypeId.get(typeId);
    if (job === undefined || resolving.has(typeId)) return EMPTY;
    resolving.add(typeId);
    const set = new Set(job.baseJob === undefined ? EMPTY : resolve(job.baseJob));
    resolving.delete(typeId);
    for (const atomic of job.allowedAtomics) set.add(atomic);
    for (const atomic of job.forbiddenAtomics) set.delete(atomic);
    resolved.set(typeId, set);
    return set;
  };

  for (const job of jobs) resolve(job.typeId);
  CACHE.set(jobs, resolved);
  return resolved;
}

/**
 * The `setatomic` binding `jobType` plays for `atomicId`, `bindingOf` reading one tribe's rows by job: the
 * job's own, else its `baseJob`'s, up the `jobtypes.ini` `baseatomics` chain while the parent may run the
 * atomic ({@link resolveJobAtomics}). Original behavior (the owner's reading): a missing binding retries
 * the parent only where the parent's allow flag admits the atomic, and a chain that binds nothing plays
 * no clip. A missing parent ends the walk, and so does a cycle, which load rejects anyway.
 */
export function inheritedAtomicBinding<Binding>(
  jobs: readonly JobAtomicsRow[],
  jobType: number,
  atomicId: number,
  bindingOf: (jobType: number) => Binding | undefined,
): Binding | undefined {
  const allowed = resolveJobAtomics(jobs);
  const bases = baseJobsOf(jobs);
  // A chain visits each job at most once, so more steps than jobs means a cycle.
  for (let job: number | undefined = jobType, steps = 0; job !== undefined && steps <= bases.size; steps++) {
    const bound = bindingOf(job);
    if (bound !== undefined) return bound;
    const parent = bases.get(job);
    if (parent === undefined || allowed.get(parent)?.has(atomicId) !== true) return undefined;
    job = parent;
  }
  return undefined;
}

/** Each job's `baseJob`, the first row of a repeated typeId winning, as {@link resolveJobAtomics} reads. */
function baseJobsOf(jobs: readonly JobAtomicsRow[]): ReadonlyMap<number, number> {
  const cached = BASE_JOBS.get(jobs);
  if (cached !== undefined) return cached;
  const bases = new Map<number, number>();
  for (const [typeId, job] of firstByTypeId(jobs))
    if (job.baseJob !== undefined) bases.set(typeId, job.baseJob);
  BASE_JOBS.set(jobs, bases);
  return bases;
}

/** Prayer is atomic 12 in `jobtypes.ini`; ability is separate from `needsReligionFlag`. */
export function jobCanPray(jobs: readonly JobType[], jobType: number | null): boolean {
  return jobType !== null && (resolveJobAtomics(jobs).get(jobType)?.has(12) ?? false);
}
