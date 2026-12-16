import { type ContentSet, isFoldedJob } from '@open-northland/data';
import { heldWeapon } from '@open-northland/world/game/sandbox/index';

/** A `spawnSettler` payload's trade and weapon slot for a person of the profession whose job row is
 *  `profession`, holding the weapon good of slug `weapon` when one is named. A job a person is only played
 *  as names no profession. */
export function personSpawnOf(
  content: ContentSet,
  profession: string,
  weapon?: string,
): { jobType: number; equipment?: { readonly weapon: { readonly goodType: number } } } {
  const job = content.jobs.find((row) => row.id === profession)?.typeId;
  if (job === undefined || isFoldedJob(content, job)) throw new Error(`no profession ${profession}`);
  if (weapon === undefined) return { jobType: job };
  const held = heldWeapon(content.goods, weapon);
  if (held === undefined) throw new Error(`no weapon good ${weapon}`);
  return { jobType: job, equipment: held };
}
