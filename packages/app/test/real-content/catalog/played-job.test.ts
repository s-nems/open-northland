import { type ContentSet, peopleTable, personJobOfView, playedJob } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

const CIVILIZATIONS = ['viking', 'frank', 'saracen', 'byzantine', 'egypt'];
const MONSTERS = ['weresnake', 'werewolf', 'dragon'];

/** The weapon row a soldier of `tribe` wields as `classJob`: the row its weapon good selects, as the
 *  equip effect stamps it. */
function wornRowOf(content: ContentSet, tribe: number, classJob: number): number | undefined {
  const good = content.weapons.find((row) => row.tribeType === tribe && row.jobType === classJob)?.goodType;
  return content.weapons.find((row) => row.tribeType === tribe && row.goodType === good)?.typeId;
}

/**
 * The person lanes against the REAL pack: every job a people offers is the job its identity resolves
 * back to, and every species is played as the job the map format names it by. A lane that folded a job
 * wrongly would draw, arm or count a person as someone else once the sim stores the identity.
 */
describe.runIf(hasRealIr())('the played job over the real IR', () => {
  it('resolves every job a people offers from the identity the job plays', async () => {
    const { real } = await loadContentUnderTest();
    const tribes = new Map(real.tribes.map((tribe) => [tribe.id, tribe.typeId]));
    const jobs = new Map(real.jobs.map((job) => [job.id, job]));
    let resolved = 0;
    for (const { tribe, offers } of peopleTable(real).peoples) {
      const tribeType = tribes.get(tribe) ?? Number.NaN;
      for (const slug of offers) {
        const job = jobs.get(slug);
        const plays = job?.plays;
        expect(plays, `${tribe} ${slug} plays nothing`).toBeDefined();
        if (job === undefined || plays === undefined) continue;
        const who = {
          tribe: tribeType,
          jobType: plays.profession,
          stage: plays.stage,
          female: plays.female,
          hero: plays.hero,
          weaponTypeId: plays.armed ? wornRowOf(real, tribeType, job.typeId) : undefined,
        };
        expect(playedJob(real, who), `${tribe} ${slug}`).toBe(job.typeId);
        // The job a person holds is the one he is played as, but for a soldier's class.
        if (plays.armed !== true)
          expect(personJobOfView(real, who), `${tribe} ${slug} held`).toBe(job.typeId);
        resolved++;
      }
    }
    expect(resolved).toBeGreaterThan(0);
  });

  it('plays every species as the tribe and job the map format names it by', async () => {
    const { real } = await loadContentUnderTest();
    const tribes = new Map(real.tribes.map((tribe) => [tribe.typeId, tribe.id]));
    const jobs = new Map(real.jobs.map((job) => [job.typeId, job.id]));
    const named = peopleTable(real).monsters.map(({ species, tribe, job }) => ({ species, tribe, job }));
    const played = real.species.map((row) => ({
      species: row.id,
      tribe: tribes.get(row.tribe),
      job: jobs.get(playedJob(real, { tribe: row.tribe, jobType: null, species: row.typeId }) ?? Number.NaN),
    }));
    expect(played).toEqual(named);
  });

  it('kinds the five peoples civilizations, the monster peoples monsters and the wildlife animals', async () => {
    const { real } = await loadContentUnderTest();
    const byKind = (kind: string) =>
      real.tribes.filter((tribe) => tribe.kind === kind).map((tribe) => tribe.id);
    expect(byKind('civilization')).toEqual(CIVILIZATIONS);
    expect(byKind('monster')).toEqual(MONSTERS);
    const animals = new Set(real.animals.map((animal) => animal.tribeType));
    expect(real.tribes.filter((tribe) => tribe.kind === 'animal').map((tribe) => tribe.typeId)).toEqual(
      real.tribes.filter((tribe) => animals.has(tribe.typeId)).map((tribe) => tribe.typeId),
    );
  });
});
