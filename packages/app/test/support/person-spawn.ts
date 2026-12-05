import { armedClassOf, type ContentSet, heroPersonOf } from '@open-northland/data';

/** A `spawnSettler` payload's trade, hero and weapon slot for a person of `tribe` shown as the job whose
 *  row is `slug`: an armed class is the soldier holding the weapon good that plays him as it, a hero's job
 *  the hero profession with his hero, any other job is itself. */
export function personSpawnOf(
  content: ContentSet,
  tribe: number,
  slug: string,
): { jobType: number; hero?: number; equipment?: { weapon: { goodType: number } } } {
  const job = content.jobs.find((row) => row.id === slug)?.typeId;
  if (job === undefined) throw new Error(`no job ${slug}`);
  const hero = heroPersonOf(content, job);
  if (hero !== undefined) return { jobType: hero.profession, hero: hero.hero };
  const armed = armedClassOf(content, tribe, job);
  return armed === undefined
    ? { jobType: job }
    : { jobType: armed.profession, equipment: { weapon: { goodType: armed.weaponGood } } };
}
