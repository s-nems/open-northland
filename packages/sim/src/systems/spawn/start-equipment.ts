import type { EquipClass } from '@open-northland/data';
import { fighterMayWear, heroMayCarryClass } from '../readviews/equip-pick.js';
import { isFighterJobOfRows, type JobRows } from '../readviews/jobs.js';

/** The person lane of the job of slug `jobId` among `jobs`, the first declared; undefined for none. */
function playsOf(jobs: JobRows, jobId: string | undefined) {
  return jobs.find((job) => job.id === jobId)?.plays;
}

/**
 * Whether a person created into the job of slug `jobId` (among `jobs`) may hold a good of class `equip` from
 * his first tick, by the rules of the change-equipment window read off who the job's person lane folds into
 * it: a grown man who is no hero any good his trade may wear, a hero a bag good that works without needs,
 * a woman or a child nothing.
 */
export function mayStartWith(jobs: JobRows, jobId: string, equip: EquipClass): boolean {
  const plays = playsOf(jobs, jobId);
  if (plays?.stage !== undefined || plays?.female === true) return false;
  if (plays?.hero !== undefined) return heroMayCarryClass(equip);
  const profession = plays?.profession ?? jobs.find((job) => job.id === jobId)?.typeId ?? null;
  return fighterMayWear(isFighterJobOfRows(jobs, profession), equip.category);
}

/**
 * Whether a person created into the job of slug `jobId` (among `jobs`) may take a hit point pool and a drawn
 * size of his own from a map: a grown person may; a baby or a child, whom the job's person lane folds at a
 * stage, keeps the pool and the size of his stage, which his growing up would otherwise carry on into the
 * grown man.
 */
export function mayTakeOwnBody(jobs: JobRows, jobId: string | undefined): boolean {
  return playsOf(jobs, jobId)?.stage === undefined;
}
