import {
  ANIMAL_AGE_JOBS,
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  HERO_PROFESSION,
  PROFESSION_JOBS,
  peopleTable,
  personJob,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

/**
 * The job-role derivation over the REAL extracted job table - the join the fallback catalog cannot prove.
 * `jobtypes.ini` has no role field, so the sim reads the roles off each job's extracted id slug; a slug
 * rename upstream would otherwise silently turn the soldiers into civilians, or move a job across the
 * soldier/hero line and reroute its general fight XP.
 */

/** The `jobtypes.ini` ids of the soldier and hero trades, less the sabre and axe ones our data pack retires. */
const SOLDIER_JOBS = [31, 32, 33, 34, 35, 40, 41];
const HERO_JOBS = [42, 43, 44, 45, 47];
const SCOUT_JOB = 27;

describe.runIf(hasRealIr())('job roles over the real IR', () => {
  it('reads exactly the soldier, hero and scout trades of jobtypes.ini as such', async () => {
    const { real } = await loadContentUnderTest();
    const jobs = real.jobs.map((job) => job.typeId).sort((a, b) => a - b);
    expect(jobs.filter((job) => systems.isSoldierJob(real, job))).toEqual(SOLDIER_JOBS);
    expect(jobs.filter((job) => systems.isHeroJob(real, job))).toEqual(HERO_JOBS);
    expect(systems.scoutJobType(real)).toBe(SCOUT_JOB);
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
