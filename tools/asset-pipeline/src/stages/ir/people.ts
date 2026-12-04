import {
  FEMALE_SEX,
  HERO_JOBS,
  type HeroType,
  type JobPlays,
  type JobType,
  MONSTER_RULES,
  type PeopleRows,
  type PersonJob,
  PROFESSION_JOBS,
  peopleTable,
  SOLDIER_PROFESSION,
  type SpeciesType,
  type TribeKind,
  type TribeType,
} from '@open-northland/data';

/** The rows the person lanes are derived from. */
export interface PersonLaneRows extends PeopleRows {
  readonly jobs: readonly JobType[];
  readonly tribes: readonly TribeType[];
}

export interface PersonLanes {
  /** The jobs, each person job with the identity it plays. */
  readonly jobs: JobType[];
  /** The tribes, each with its kind. */
  readonly tribes: TribeType[];
  readonly heroes: HeroType[];
  readonly species: SpeciesType[];
}

/**
 * The IR's person lanes, read off the people table the map format names people by
 * (`packages/data/src/people-table.ts`): each person job's {@link JobPlays}, the heroes of the authored
 * hero table the pack has a job for, one species per monster form with its tribe's monster rules, and
 * each tribe's kind. A species fights when it is played as a soldier.
 */
export function withPersonLanes(rows: PersonLaneRows): PersonLanes {
  const table = peopleTable(rows);
  const jobBySlug = new Map([...rows.jobs].sort((a, b) => a.typeId - b.typeId).map((job) => [job.id, job]));
  const jobNumber = (slug: string): number => {
    const job = jobBySlug.get(slug);
    if (job === undefined) throw new Error(`the people table names job "${slug}", which the content lacks`);
    return job.typeId;
  };
  const heroes: HeroType[] = HERO_JOBS.flatMap(({ typeId, hero, job, female }) =>
    jobBySlug.has(job)
      ? [{ typeId, id: hero, playedJob: jobNumber(job), ...(female ? { female } : {}) }]
      : [],
  );
  const heroNumber = new Map(heroes.map((hero) => [hero.id, hero.typeId]));
  const personJobs = new Map(table.jobs.map((row) => [row.job, row]));
  const playsOf = (row: PersonJob): JobPlays => {
    const hero = row.hero === undefined ? undefined : heroNumber.get(row.hero);
    return {
      profession: jobNumber(PROFESSION_JOBS[row.profession] ?? row.profession),
      ...(row.stage === undefined ? {} : { stage: row.stage }),
      ...(row.sex === FEMALE_SEX ? { female: true as const } : {}),
      ...(hero === undefined ? {} : { hero }),
      ...(row.armed === true ? { armed: true as const } : {}),
    };
  };
  const jobs = rows.jobs.map((job) => {
    const row = personJobs.get(job.id);
    return row === undefined ? job : { ...job, plays: playsOf(row) };
  });

  const tribeBySlug = new Map(rows.tribes.map((tribe) => [tribe.id, tribe]));
  const species: SpeciesType[] = table.monsters.map(({ species: id, tribe, job }, i) => {
    const tribeRow = tribeBySlug.get(tribe);
    if (tribeRow === undefined)
      throw new Error(`species "${id}" names tribe "${tribe}", which the content lacks`);
    return {
      typeId: i + 1,
      id,
      tribe: tribeRow.typeId,
      playedJob: jobNumber(job),
      fights: personJobs.get(job)?.profession === SOLDIER_PROFESSION,
      ...MONSTER_RULES.get(tribe),
    };
  });

  const civilizations = new Set(table.peoples.map((people) => people.tribe));
  const animals = new Set(table.animals);
  const kindOf = (tribe: TribeType): TribeKind =>
    animals.has(tribe.id) ? 'animal' : civilizations.has(tribe.id) ? 'civilization' : 'monster';
  const tribes = rows.tribes.map((tribe) => ({ ...tribe, kind: kindOf(tribe) }));
  return { jobs, tribes, heroes, species };
}
