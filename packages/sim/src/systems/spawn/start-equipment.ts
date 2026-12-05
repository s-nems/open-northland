import { type EquipClass, playsFemale, stageOfJob } from '@open-northland/data';
import { fighterMayWear, heroMayCarryClass } from '../readviews/equip-pick.js';
import { isFighterJobOfRows, isHeroJobOfRows, type JobRows, jobOfSlug } from '../readviews/jobs.js';

/**
 * Whether a person created into the job of slug `jobId` (among `jobs`) may hold a good of class `equip` from his first
 * tick, by the rules of the change-equipment window read off the job alone: a grown man who is no hero
 * any good his trade may wear, a hero a bag good that works without needs, a woman or a child nothing.
 */
export function mayStartWith(jobs: JobRows, jobId: string, equip: EquipClass): boolean {
  if (playsFemale(jobId) || stageOfJob(jobId) !== undefined) return false;
  const jobType = jobOfSlug(jobs, jobId);
  if (isHeroJobOfRows(jobs, jobType)) return heroMayCarryClass(equip);
  return fighterMayWear(isFighterJobOfRows(jobs, jobType), equip.category);
}

/**
 * Whether a person created into the job of slug `jobId` may take a hit point pool and a drawn size of
 * his own from a map: a grown person may; a baby or a child keeps the pool and the size of his stage,
 * which his growing up would otherwise carry on into the grown man.
 */
export function mayTakeOwnBody(jobId: string | undefined): boolean {
  return stageOfJob(jobId) === undefined;
}
