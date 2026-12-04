import { armedClassOf, type ContentSet } from '@open-northland/data';

/** A `spawnSettler` payload's trade and weapon slot for a person of `tribe` shown as the job whose row
 *  is `slug`: an armed class is the soldier holding the weapon good that plays him as it, any other job
 *  is itself. */
export function personSpawnOf(
  content: ContentSet,
  tribe: number,
  slug: string,
): { jobType: number; equipment?: { weapon: { goodType: number } } } {
  const job = content.jobs.find((row) => row.id === slug)?.typeId;
  if (job === undefined) throw new Error(`no job ${slug}`);
  const armed = armedClassOf(content, tribe, job);
  return armed === undefined
    ? { jobType: job }
    : { jobType: armed.profession, equipment: { weapon: { goodType: armed.weaponGood } } };
}
