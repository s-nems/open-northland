import {
  armedClassOf,
  type BuildingType,
  FEMALE_SEX,
  HERO_JOBS,
  type HeroType,
  type JobPlays,
  type JobType,
  MONSTER_RULES,
  type PeopleRows,
  type PersonJob,
  type PlayedJobRows,
  PROFESSION_JOBS,
  peopleTable,
  SOLDIER_PROFESSION,
  type SpeciesType,
  type TribeKind,
  type TribeRecord,
  type TribeType,
} from '@open-northland/data';

/** The rows the person lanes are derived from. */
export interface PersonLaneRows extends Omit<PeopleRows, 'tribes'> {
  readonly jobs: readonly JobType[];
  readonly tribes: readonly TribeRecord[];
  /** The `animaltypes` records, whose tribes are wildlife. */
  readonly animals: readonly { readonly tribeType: number }[];
  readonly buildings: readonly BuildingType[];
  readonly weapons: PlayedJobRows['weapons'];
}

export interface PersonLanes {
  /** The jobs, each person job with the identity it plays. */
  readonly jobs: JobType[];
  /** The tribes, each with its kind and without a rule row that names a weapon class, a stage or a sex. */
  readonly tribes: TribeType[];
  readonly heroes: HeroType[];
  readonly species: SpeciesType[];
  /** The buildings, a post the source names by a weapon class as the soldier's with its weapon good. */
  readonly buildings: BuildingType[];
}

/**
 * What `tribe` is: wildlife when an `[animaltype]` record names it, a monster tribe when it permits jobs
 * but no house, else a people.
 */
function tribeKind(tribe: TribeRecord, animals: ReadonlySet<number>): TribeKind {
  if (animals.has(tribe.typeId)) return 'animal';
  const permissions = tribe.permissions;
  return permissions !== undefined && permissions.house.length === 0 ? 'monster' : 'civilization';
}

/**
 * The IR's person lanes: each tribe's kind, then, read off the people table the map format names people
 * by (`packages/data/src/people-table.ts`), each person job's {@link JobPlays}, the heroes of the
 * authored hero table the pack has a job for and one species per monster form with its tribe's monster
 * rules. A species fights when it is played as a soldier.
 */
export function withPersonLanes(rows: PersonLaneRows): PersonLanes {
  const animals = new Set(rows.animals.map((animal) => animal.tribeType));
  const tribes: TribeType[] = rows.tribes.map((tribe) => ({ ...tribe, kind: tribeKind(tribe, animals) }));
  const table = peopleTable({ ...rows, tribes });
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

  const tribeBySlug = new Map(tribes.map((tribe) => [tribe.id, tribe]));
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
  const played = { jobs, heroes, species, weapons: rows.weapons };
  const unruled = new Set(jobs.flatMap((job) => (namesNoRule(job) ? [job.typeId] : [])));
  return {
    jobs,
    tribes: tribes.map((tribe) => withoutUnruledRows(tribe, unruled)),
    heroes,
    species,
    buildings: rows.buildings.map((building) => withSoldierPosts(building, played)),
  };
}

/**
 * Whether a rule row may not name `job`: a weapon class, a stage or a sex of another profession, which no
 * person holds and no rule reads. The job a hero is played as stays: a hero is discovered by it.
 */
function namesNoRule(job: JobType): boolean {
  const plays = job.plays;
  return plays !== undefined && plays.hero === undefined && plays.profession !== job.typeId;
}

/** `tribe` without the `jobEnables` and `{need,train}forjob` rows that name a job {@link namesNoRule}. */
function withoutUnruledRows(tribe: TribeType, unruled: ReadonlySet<number>): TribeType {
  return {
    ...tribe,
    jobEnables: tribe.jobEnables.filter(
      (edge) => !unruled.has(edge.jobType) && !(edge.kind === 'job' && unruled.has(edge.targetId)),
    ),
    jobRequirements: tribe.jobRequirements.filter(
      (row) => !(row.target === 'job' && unruled.has(row.targetId)),
    ),
  };
}

/** `building` with each post the source names by a weapon class (a tower's archers) as the soldier's
 *  post with the class's weapon good: the good of the class's first weapon row in file order. */
function withSoldierPosts(building: BuildingType, played: PlayedJobRows): BuildingType {
  if (building.workers.every((post) => armedClassOf(played, undefined, post.jobType) === undefined))
    return building;
  return {
    ...building,
    workers: building.workers.map((post) => {
      const armed = armedClassOf(played, undefined, post.jobType);
      return armed === undefined
        ? post
        : { jobType: armed.profession, count: post.count, weaponGood: armed.weaponGood };
    }),
  };
}
