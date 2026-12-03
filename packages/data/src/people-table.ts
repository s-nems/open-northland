import {
  CIVILIAN_JOBS,
  CIVILIAN_PROFESSION,
  HERO_JOBS,
  HERO_PROFESSION,
  MONSTER_FORMS,
  type PersonSex,
  type PersonStage,
  SOLDIER_PROFESSION,
  UNARMED_SOLDIER_JOB,
} from './catalog/person-identities.js';
import { ANIMAL_AGE_JOBS } from './missions/params.js';
import { namesOwnAsHero, peopleOnSeat, storedTribe } from './own-people.js';

/** What a map names a person as. Only a civilian has a stage or a sex, only a hero a hero's name and
 *  only a soldier a weapon. */
export interface PersonIdentity {
  /** `civilian`, `soldier`, `hero` or a trade's slug. */
  readonly profession: string;
  readonly hero?: string | undefined;
  readonly stage?: PersonStage | undefined;
  readonly sex?: PersonSex | undefined;
  /** The weapon good a soldier fights with; a soldier without one is unarmed. */
  readonly weapon?: string | undefined;
}

/** A monster by its species, or a person of a people; without a tribe, of the people of the seat. */
export type Figure =
  | { readonly species: string }
  | (PersonIdentity & { readonly tribe?: string | undefined });

/** The tribe and job the content plays a figure as. */
export interface PlayedPair {
  readonly tribe: string;
  readonly job: string;
}

/** One job a person is played as, with the identity that names it. A soldier's weapon is his people's
 *  to bind, so an armed class is marked and the binding is a {@link PeopleTable} class. */
export interface PersonJob {
  readonly job: string;
  readonly profession: string;
  readonly hero?: string;
  readonly stage?: PersonStage;
  readonly sex?: PersonSex;
  readonly armed?: true;
}

/** Who a map may place, as the content lists it: plain JSON, so it crosses to a worker. */
export interface PeopleTable {
  /** The person jobs, in job number order. */
  readonly jobs: readonly PersonJob[];
  /** The soldier class each people fights a weapon good as. */
  readonly classes: readonly { readonly tribe: string; readonly weapon: string; readonly job: string }[];
  /** The peoples, each with the person jobs it offers. */
  readonly peoples: readonly { readonly tribe: string; readonly offers: readonly string[] }[];
  /** The monster species, each with the pair it is played as. */
  readonly monsters: readonly (PlayedPair & { readonly species: string })[];
  /** The tribes with an animal record. */
  readonly animals: readonly string[];
}

/** The content rows the table is read from, as structural picks so the raw fetched IR, a parsed content
 *  set and a conversion view all qualify. */
export interface PeopleRows {
  readonly tribes?: readonly {
    readonly typeId?: number | undefined;
    readonly id?: string | undefined;
    readonly permissions?: { readonly job: readonly number[]; readonly house: readonly number[] } | undefined;
  }[];
  readonly jobs?: readonly {
    readonly typeId?: number | undefined;
    readonly id?: string | undefined;
    readonly baseJob?: number | undefined;
  }[];
  readonly goods?: readonly { readonly typeId?: number | undefined; readonly id?: string | undefined }[];
  readonly weapons?: readonly {
    readonly tribeType?: number | undefined;
    readonly goodType?: number | undefined;
    readonly jobType?: number | undefined;
  }[];
  readonly animals?: readonly { readonly tribeType?: number | undefined }[];
  /** A vehicle's record, of which the job of its crew is read. */
  readonly vehicles?: readonly {
    readonly typeId?: number | undefined;
    readonly jobId?: number | undefined;
  }[];
}

interface NumberedJob {
  readonly typeId: number;
  readonly id: string;
  readonly baseJob?: number | undefined;
}

/**
 * The people table of `rows`. A people is a tribe that builds: one with house permissions, or with no
 * permissions at all, which offers every person job. A monster tribe has job permissions and no houses.
 * A soldier class is a job descending from the unarmed soldier that a people's weapon row binds a good
 * to; a trade is any person job left: no vehicle's crew, no animal's age, no named civilian, soldier
 * or hero.
 */
export function peopleTable(rows: PeopleRows): PeopleTable {
  const numbered: NumberedJob[] = (rows.jobs ?? [])
    .flatMap(({ typeId, id, baseJob }) =>
      typeId === undefined || id === undefined ? [] : [{ typeId, id, baseJob }],
    )
    .sort((a, b) => a.typeId - b.typeId);
  const jobById = new Map(numbered.map((job) => [job.typeId, job]));
  const jobBySlug = new Map(numbered.map((job) => [job.id, job]));
  const goodById = new Map(
    (rows.goods ?? []).flatMap(({ typeId, id }): [number, string][] =>
      typeId === undefined || id === undefined ? [] : [[typeId, id]],
    ),
  );
  const animalTribes = new Set((rows.animals ?? []).map((animal) => animal.tribeType));
  const crewJobs = new Set((rows.vehicles ?? []).map((vehicle) => vehicle.jobId));
  const animalJobs = new Set<string>(Object.values(ANIMAL_AGE_JOBS));

  const civilians = new Map(CIVILIAN_JOBS.map((row) => [row.job, row]));
  const heroes = new Map(HERO_JOBS.map((row) => [row.job, row.hero]));
  const unarmed = jobBySlug.get(UNARMED_SOLDIER_JOB);
  const descendsFromSoldier = (job: NumberedJob): boolean => {
    const seen = new Set<number>();
    for (let at = job.baseJob; at !== undefined && !seen.has(at); at = jobById.get(at)?.baseJob) {
      if (at === unarmed?.typeId) return true;
      seen.add(at);
    }
    return false;
  };

  const tribes = (rows.tribes ?? []).flatMap(({ typeId, id, permissions }) =>
    typeId === undefined || id === undefined ? [] : [{ typeId, id, permissions }],
  );
  const peoples = tribes.filter(
    (tribe) =>
      !animalTribes.has(tribe.typeId) &&
      (tribe.permissions === undefined || tribe.permissions.house.length > 0),
  );
  const peopleIds = new Set(peoples.map((tribe) => tribe.typeId));

  const classes: { tribe: string; weapon: string; job: string; typeId: number }[] = [];
  for (const { tribeType, goodType, jobType } of rows.weapons ?? []) {
    const tribe = tribes.find((each) => each.typeId === tribeType);
    const job = jobType === undefined ? undefined : jobById.get(jobType);
    const weapon = goodType === undefined ? undefined : goodById.get(goodType);
    if (tribe === undefined || job === undefined || weapon === undefined) continue;
    if (!peopleIds.has(tribe.typeId) || heroes.has(job.id) || !descendsFromSoldier(job)) continue;
    if (classes.some((row) => row.tribe === tribe.id && row.weapon === weapon)) continue;
    classes.push({ tribe: tribe.id, weapon, job: job.id, typeId: job.typeId });
  }
  classes.sort((a, b) => a.typeId - b.typeId);
  const classJobs = new Set(classes.map((row) => row.job));

  const jobs: PersonJob[] = [];
  for (const job of numbered) {
    if (crewJobs.has(job.typeId) || animalJobs.has(job.id)) continue;
    const civilian = civilians.get(job.id);
    const hero = heroes.get(job.id);
    if (civilian !== undefined) {
      const { stage, sex } = civilian;
      jobs.push({
        job: job.id,
        profession: CIVILIAN_PROFESSION,
        ...(stage === undefined ? {} : { stage }),
        ...(sex === undefined ? {} : { sex }),
      });
    } else if (hero !== undefined) jobs.push({ job: job.id, profession: HERO_PROFESSION, hero });
    else if (job === unarmed) jobs.push({ job: job.id, profession: SOLDIER_PROFESSION });
    else if (classJobs.has(job.id)) jobs.push({ job: job.id, profession: SOLDIER_PROFESSION, armed: true });
    // A soldier's job no people binds a weapon to has no name.
    else if (!descendsFromSoldier(job)) jobs.push({ job: job.id, profession: job.id });
  }
  // A people offers a class only with the weapon it binds to it; a monster's form needs no weapon.
  const armed = (job: PersonJob, tribe: string): boolean =>
    job.armed !== true || classes.some((row) => row.tribe === tribe && row.job === job.job);
  const permittedJobs = (permitted: readonly number[] | undefined): PersonJob[] =>
    permitted === undefined
      ? jobs
      : jobs.filter((row) => permitted.includes(jobBySlug.get(row.job)?.typeId ?? Number.NaN));

  const monsters: (PlayedPair & { species: string })[] = [];
  for (const tribe of tribes) {
    if (peopleIds.has(tribe.typeId) || animalTribes.has(tribe.typeId)) continue;
    for (const { job } of permittedJobs(tribe.permissions?.job ?? [])) {
      const species =
        job === UNARMED_SOLDIER_JOB
          ? tribe.id
          : MONSTER_FORMS.find((form) => form.tribe === tribe.id && form.job === job)?.species;
      if (species !== undefined) monsters.push({ species, tribe: tribe.id, job });
    }
  }
  return {
    jobs,
    classes: classes.map(({ tribe, weapon, job }) => ({ tribe, weapon, job })),
    peoples: peoples.map((tribe) => ({
      tribe: tribe.id,
      offers: permittedJobs(tribe.permissions?.job)
        .filter((job) => armed(job, tribe.id))
        .map((row) => row.job),
    })),
    monsters,
    animals: tribes.filter((tribe) => animalTribes.has(tribe.typeId)).map((tribe) => tribe.id),
  };
}

/** Why a figure names no pair the content plays. */
export type FigureMiss =
  /** No tribe is named and the seat has none. */
  | { readonly miss: 'noTribe' }
  | { readonly miss: 'unknownTribe'; readonly tribe: string }
  /** A monster or animal tribe, which no person is of. */
  | { readonly miss: 'notAPeople'; readonly tribe: string }
  | { readonly miss: 'unknownProfession'; readonly profession: string }
  | { readonly miss: 'unknownHero'; readonly hero: string }
  | { readonly miss: 'unknownSpecies'; readonly species: string }
  /** The people has no job for the identity, or no soldier class for the weapon. */
  | { readonly miss: 'unoffered'; readonly tribe: string };

/** Why a tribe and job pair has no name as a figure. */
export type PairMiss = 'unknownTribe' | 'animalTribe' | 'notAPerson' | 'unoffered';

/** The two directions between what a map names and the pair the content plays. */
export interface PeopleIndex {
  /** The professions the content has a job for: the format's own words, then the trades. */
  readonly professions: readonly string[];
  readonly heroes: readonly string[];
  /** The monster species. */
  readonly species: readonly string[];
  isPeople(tribe: string): boolean;
  /** The job `identity` is played as: of people `tribe`, or without one of any people, where the
   *  peoples that bind the weapon agree. Undefined for an identity the content has no job for. */
  jobOf(identity: PersonIdentity, tribe?: string): string | undefined;
  /** The identity job `job` is named as, a soldier's weapon by the binding of people `tribe` or
   *  without one of the first people that binds it. Undefined for a job no person is played as. */
  identityOf(job: string, tribe?: string): PersonIdentity | undefined;
  /** The pair `figure` is played as on a seat of `seatTribe`. */
  played(figure: Figure, seatTribe: string | undefined): PlayedPair | FigureMiss;
  /** The figure that names `pair` on a seat of `seatTribe`: a people's own person without a tribe, a
   *  hero always with one. */
  named(pair: PlayedPair, seatTribe: string | undefined): Figure | { readonly miss: PairMiss };
  /** The soldier jobs of people `tribe`, the unarmed one and each class, in job number order. */
  soldierJobs(tribe: string): readonly string[];
}

const FORMAT_PROFESSIONS: readonly string[] = [CIVILIAN_PROFESSION, SOLDIER_PROFESSION, HERO_PROFESSION];

export function peopleIndex(table: PeopleTable): PeopleIndex {
  const offers = new Map(table.peoples.map((people) => [people.tribe, new Set(people.offers)]));
  const monsters = new Map(table.monsters.map((row) => [row.species, row]));
  const monsterTribes = new Set(table.monsters.map((row) => row.tribe));
  const animals = new Set(table.animals);
  const rowOfJob = new Map(table.jobs.map((row) => [row.job, row]));
  const named = table.jobs.filter((row) => row.armed !== true);
  const classOf = (weapon: string, tribe: string | undefined): string | undefined => {
    const bound = table.classes.filter(
      (row) => row.weapon === weapon && (tribe === undefined || row.tribe === tribe),
    );
    const job = bound[0]?.job;
    return bound.every((row) => row.job === job) ? job : undefined;
  };
  const jobOf = (identity: PersonIdentity, tribe?: string): string | undefined => {
    switch (identity.profession) {
      case CIVILIAN_PROFESSION:
        return named.find(
          (row) =>
            row.profession === CIVILIAN_PROFESSION &&
            row.stage === identity.stage &&
            row.sex === identity.sex,
        )?.job;
      case HERO_PROFESSION:
        return named.find((row) => row.profession === HERO_PROFESSION && row.hero === identity.hero)?.job;
      case SOLDIER_PROFESSION:
        return identity.weapon === undefined
          ? named.find((row) => row.profession === SOLDIER_PROFESSION)?.job
          : classOf(identity.weapon, tribe);
      default:
        return named.find((row) => row.profession === identity.profession)?.job;
    }
  };
  const identityOf = (job: string, tribe?: string): PersonIdentity | undefined => {
    const row = rowOfJob.get(job);
    if (row === undefined) return undefined;
    if (row.armed !== true) {
      const { profession, hero, stage, sex } = row;
      return {
        profession,
        ...(hero === undefined ? {} : { hero }),
        ...(stage === undefined ? {} : { stage }),
        ...(sex === undefined ? {} : { sex }),
      };
    }
    const weapon = table.classes.find(
      (bound) => bound.job === job && (tribe === undefined || bound.tribe === tribe),
    )?.weapon;
    return weapon === undefined ? undefined : { profession: SOLDIER_PROFESSION, weapon };
  };
  const professions = [...new Set(table.jobs.map((row) => row.profession))];
  return {
    professions: [
      ...FORMAT_PROFESSIONS.filter((word) => professions.includes(word)),
      ...professions.filter((profession) => !FORMAT_PROFESSIONS.includes(profession)),
    ],
    heroes: table.jobs.flatMap((row) => (row.hero === undefined ? [] : [row.hero])),
    species: table.monsters.map((row) => row.species),
    isPeople: (tribe) => offers.has(tribe),
    jobOf,
    identityOf,
    played(figure, seatTribe) {
      if ('species' in figure) {
        const monster = monsters.get(figure.species);
        return monster === undefined
          ? { miss: 'unknownSpecies', species: figure.species }
          : { tribe: monster.tribe, job: monster.job };
      }
      const tribe = peopleOnSeat(figure.tribe, seatTribe);
      if (tribe === undefined) return { miss: 'noTribe' };
      const offered = offers.get(tribe);
      if (offered === undefined) {
        return monsterTribes.has(tribe) || animals.has(tribe)
          ? { miss: 'notAPeople', tribe }
          : { miss: 'unknownTribe', tribe };
      }
      const job = jobOf(figure, tribe);
      if (job !== undefined) return offered.has(job) ? { tribe, job } : { miss: 'unoffered', tribe };
      if (figure.profession === HERO_PROFESSION) {
        return { miss: 'unknownHero', hero: figure.hero ?? '' };
      }
      return figure.profession === SOLDIER_PROFESSION || professions.includes(figure.profession)
        ? { miss: 'unoffered', tribe }
        : { miss: 'unknownProfession', profession: figure.profession };
    },
    named({ tribe, job }, seatTribe) {
      const offered = offers.get(tribe);
      if (offered === undefined) {
        if (animals.has(tribe)) return { miss: 'animalTribe' };
        if (!monsterTribes.has(tribe)) return { miss: 'unknownTribe' };
        const monster = table.monsters.find((row) => row.tribe === tribe && row.job === job);
        return monster === undefined ? { miss: 'unoffered' } : { species: monster.species };
      }
      const identity = identityOf(job, tribe);
      if (identity === undefined) return { miss: rowOfJob.has(job) ? 'unoffered' : 'notAPerson' };
      if (!offered.has(job)) return { miss: 'unoffered' };
      const stored = storedTribe(tribe, seatTribe, namesOwnAsHero(identity.profession));
      return stored === undefined ? identity : { tribe: stored, ...identity };
    },
    soldierJobs: (tribe) =>
      table.jobs
        .filter(
          (row) =>
            row.profession === SOLDIER_PROFESSION &&
            (row.armed !== true ||
              table.classes.some((bound) => bound.tribe === tribe && bound.job === row.job)),
        )
        .map((row) => row.job),
  };
}
