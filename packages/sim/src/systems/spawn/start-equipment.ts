import type { EquipClass } from '@open-northland/data';
import { isFighterRole, jobRoleOfId } from '../../core/content-index/jobs.js';
import { isFemaleJobId } from '../family/eligibility.js';
import { ageClassOfJobId } from '../lifecycle/ageclass.js';
import { fighterMayWear, heroMayCarryClass } from '../readviews/equip-pick.js';

/**
 * Whether a person created into the job of slug `jobId` may hold a good of class `equip` from his first
 * tick, by the rules of the change-equipment window read off the job alone: a grown man who is no hero
 * any good his trade may wear, a hero a bag good that works without needs, a woman or a child nothing.
 */
export function mayStartWith(jobId: string, equip: EquipClass): boolean {
  if (isFemaleJobId(jobId) || ageClassOfJobId(jobId) !== 'adult') return false;
  const role = jobRoleOfId(jobId);
  if (role === 'hero') return heroMayCarryClass(equip);
  return fighterMayWear(isFighterRole(role), equip.category);
}

/**
 * Whether a person created into the job of slug `jobId` may take a hit point pool and a drawn size of
 * his own from a map: a grown person may; a baby or a child keeps the pool and the size of his stage,
 * which his growing up would otherwise carry on into the grown man.
 */
export function mayTakeOwnBody(jobId: string | undefined): boolean {
  return ageClassOfJobId(jobId) === 'adult';
}
