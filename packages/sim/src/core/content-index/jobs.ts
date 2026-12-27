import {
  HERO_JOBS,
  HERO_PROFESSION,
  type JobType,
  PROFESSION_JOBS,
  SOLDIER_PROFESSION,
} from '@open-northland/data';

/** The civilian (`logicdefines.inc` `JOB_TYPE_HUMAN_CIVILIST = 6`): the profession of every person
 *  without a trade, a woman and a child included; a grown boy is one the player re-trades. */
export const CIVILIST_JOB = 6;

/** The rule-relevant trades a job id names; any other civilian trade names none ({@link jobRoleOfId}). */
export type JobRole = 'scout' | 'hunter' | 'druid';

/**
 * The role a `jobtypes` id slug names. Approximation over the extracted job name: `jobtypes.ini` declares
 * no role field, and slug classification is the existing precedent for a trade the data does not flag
 * (`_sea`, `carrier`).
 */
export function jobRoleOfId(id: string): JobRole | null {
  if (id === 'scout') return 'scout';
  if (id === 'hunter') return 'hunter';
  if (id === 'druid') return 'druid';
  return null;
}

/** The two combat professions and the jobs of each: its own and every job it is played as. */
export interface FighterJobs {
  /** The soldier's profession (the format's `soldier`), null for a content without one. */
  readonly soldierProfession: number | null;
  readonly heroProfession: number | null;
  readonly soldier: ReadonlySet<number>;
  readonly hero: ReadonlySet<number>;
}

/** A job row as {@link fighterJobs} reads it. */
export type FighterRow = {
  readonly id: string;
  readonly baseJob?: number | undefined;
  readonly plays?: JobType['plays'];
};

/** The jobs the format names the heroes by (`HERO_JOBS`), which a content without the IR's `plays` lane
 *  marks a hero's job by, as the people table does. */
const HERO_JOB_SLUGS: ReadonlySet<string> = new Set(HERO_JOBS.map((row) => row.job));

/**
 * The jobs of the soldier and the hero. Each profession is the job the format names it by
 * (`PROFESSION_JOBS`). A hero's job is one the IR's `plays` names a hero for or the format names a hero's
 * (`HERO_JOBS`); a soldier's is one `plays` folds into the soldier, or one descending from the soldier's
 * job (`baseJob`), as the people table finds a weapon class. Soldier and hero stay apart because fight-XP
 * routing feeds their general tracks separately.
 */
export function fighterJobs(jobs: ReadonlyMap<number, FighterRow>): FighterJobs {
  const bySlug = new Map<string, number>();
  for (const [typeId, job] of jobs) if (!bySlug.has(job.id)) bySlug.set(job.id, typeId);
  const soldierProfession = bySlug.get(PROFESSION_JOBS[SOLDIER_PROFESSION] ?? '') ?? null;
  const heroProfession = bySlug.get(PROFESSION_JOBS[HERO_PROFESSION] ?? '') ?? null;
  const descendsFromSoldier = (job: FighterRow): boolean => {
    const seen = new Set<number>();
    for (let at = job.baseJob; at !== undefined && !seen.has(at); at = jobs.get(at)?.baseJob) {
      if (at === soldierProfession) return true;
      seen.add(at);
    }
    return false;
  };
  const soldier = new Set<number>();
  const hero = new Set<number>();
  for (const [typeId, job] of jobs) {
    const profession = job.plays?.profession;
    if (
      typeId === heroProfession ||
      job.plays?.hero !== undefined ||
      profession === heroProfession ||
      HERO_JOB_SLUGS.has(job.id)
    )
      hero.add(typeId);
    else if (typeId === soldierProfession || profession === soldierProfession || descendsFromSoldier(job))
      soldier.add(typeId);
  }
  return { soldierProfession, heroProfession, soldier, hero };
}

/**
 * Whether a job id names the transport trade - the original's carrier (`logicworker 24`), which ferries
 * goods but never operates a workshop's craft. Approximation over the extracted job name, on the same
 * basis as {@link jobRoleOfId}: no readable rule file carries a transport flag, and both the sandbox
 * content and the extraction pipeline emit this job under the stable `carrier` slug.
 */
export function isCarrierJobId(id: string): boolean {
  return id === 'carrier';
}

/** Whether a job id names the trader (`jobtypes.ini` 25), the trade that plies a cart between two
 *  houses. */
export function isTraderJobId(id: string): boolean {
  return id === 'trader';
}

/** The job typeIds of each role. */
export type JobRoleSets = Readonly<Record<JobRole, ReadonlySet<number>>>;

/** Split `jobs` (the index's by-typeId table, so a duplicate typeId is already resolved) into the roles. */
export function jobRoleSets(jobs: ReadonlyMap<number, JobType>): JobRoleSets {
  const sets: Record<JobRole, Set<number>> = {
    scout: new Set(),
    hunter: new Set(),
    druid: new Set(),
  };
  for (const [typeId, job] of jobs) {
    const role = jobRoleOfId(job.id);
    if (role !== null) sets[role].add(typeId);
  }
  return sets;
}
