import {
  ANIMAL_AGE_JOBS,
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  HERO_PROFESSION,
  PROFESSION_JOBS,
  peopleIndex,
  peopleTable,
  personJob,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  expectJobRolesMatchTheOldBands,
  HERO_JOB_MAX,
  HERO_JOB_MIN,
  jobRoleIds,
  SCOUT_JOB,
  SOLDIER_JOB_MAX,
  SOLDIER_JOB_MIN,
} from '../../../../world/test/support/job-roles.js';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

/**
 * The job-role derivation over the REAL extracted job table - the join the fallback catalog cannot prove.
 * `jobtypes.ini` has no role field, so the sim reads the roles off each job's extracted id slug; a slug
 * rename upstream would otherwise silently turn the soldiers into civilians, or move a job across the
 * soldier/hero line and reroute its general fight XP.
 */
/** The sabre and axe soldiers and the axe hero, which our data pack retires from the bands. */
const RETIRED_JOBS: ReadonlySet<number> = new Set([36, 37, 38, 39, 46]);
const PEOPLES = ['viking', 'frank', 'saracen', 'byzantine', 'egypt'];
const SPECIES = [
  'weresnake_sheep',
  'weresnake_chicken',
  'weresnake',
  'weresnake_lion',
  'weresnake_wolf',
  'weresnake_bear',
  'werewolf',
  'dragon',
];
const SOLDIER_JOBS = [
  'soldier_unarmed',
  'soldier_spear_wooden',
  'soldier_spear_iron',
  'soldier_sword_short',
  'soldier_sword_long',
  'soldier_bow_short',
  'soldier_bow_long',
];
const span = (lo: number, hi: number): number[] =>
  Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((job) => !RETIRED_JOBS.has(job));

describe.runIf(hasRealIr())('job roles over the real IR', () => {
  it('classifies every extracted job as the jobtypes.ini id bands did', async () => {
    const { real } = await loadContentUnderTest();
    expectJobRolesMatchTheOldBands(real);
  });

  it('resolves the whole soldier and hero bands, so the check above is not vacuous', async () => {
    const { real } = await loadContentUnderTest();
    const roles = jobRoleIds(real);
    expect(roles.soldiers).toEqual(span(SOLDIER_JOB_MIN, SOLDIER_JOB_MAX));
    expect(roles.heroes).toEqual(span(HERO_JOB_MIN, HERO_JOB_MAX));
    expect(roles.scout).toBe(SCOUT_JOB);
  });

  // The map format names a person by the committed identity table; the sim classifies the same jobs by
  // their slugs. A job either side reads differently would place a map's person as someone else.
  it('names every person job as the sim classifies it', async () => {
    const { real } = await loadContentUnderTest();
    const table = peopleTable(real);
    const crewJobs = new Set(real.vehicles.map((vehicle) => vehicle.jobId));
    const animalAges = new Set<string>(Object.values(ANIMAL_AGE_JOBS));
    const personJobs = real.jobs.filter((job) => !crewJobs.has(job.typeId) && !animalAges.has(job.id));
    const civilian = real.jobs.find((job) => job.id === PROFESSION_JOBS[CIVILIAN_PROFESSION])?.typeId;
    if (civilian === undefined) throw new Error('the pack has no civilian');
    expect(table.jobs.map((row) => row.job)).toEqual(personJobs.map((job) => job.id));
    for (const row of table.jobs) {
      const typeId = real.jobs.find((job) => job.id === row.job)?.typeId ?? null;
      expect(row.profession === SOLDIER_PROFESSION, `soldier: ${row.job}`).toBe(
        systems.isSoldierJob(real, typeId),
      );
      expect(row.profession === HERO_PROFESSION, `hero: ${row.job}`).toBe(systems.isHeroJob(real, typeId));
      // The sim folds a civilian's stage and sex by the IR's person lane into the job the table names.
      if (row.profession !== CIVILIAN_PROFESSION) expect(row.stage, `stage: ${row.job}`).toBeUndefined();
      else
        expect(personJob(real, civilian, row.stage, row.sex === FEMALE_SEX), `fold: ${row.job}`).toBe(typeId);
    }
  });

  it('gives every people a class for each weapon and names every job it offers', async () => {
    const { real } = await loadContentUnderTest();
    const table = peopleTable(real);
    const people = peopleIndex(table);
    expect(table.peoples.map((row) => row.tribe)).toEqual(PEOPLES);
    expect(people.species).toEqual(SPECIES);
    for (const { tribe, offers } of table.peoples) {
      expect(people.soldierJobs(tribe)).toEqual(SOLDIER_JOBS);
      for (const job of offers) {
        const figure = people.named({ tribe, job }, undefined);
        expect('miss' in figure ? figure : people.played(figure, undefined), `${tribe} ${job}`).toEqual({
          tribe,
          job,
        });
      }
    }
  });

  it('names a species for every job a monster tribe is permitted, so the table drops none', async () => {
    const { real } = await loadContentUnderTest();
    const table = peopleTable(real);
    const named = new Set([...table.peoples.map((row) => row.tribe), ...table.animals]);
    const slugs = new Map(real.jobs.map((job) => [job.typeId, job.id]));
    const monsterJobs = real.tribes.flatMap((tribe) =>
      named.has(tribe.id) || tribe.permissions === undefined
        ? []
        : tribe.permissions.job.map((job) => `${tribe.id} ${slugs.get(job) ?? job}`),
    );
    expect(monsterJobs.length).toBeGreaterThan(0);
    expect(monsterJobs.sort()).toEqual(table.monsters.map(({ tribe, job }) => `${tribe} ${job}`).sort());
  });
});
