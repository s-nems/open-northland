import type { WeaponType } from '@open-northland/data';
import { type SnapshotEntity, settlerTribeOf } from './snapshot/index.js';

/** UI grouping uses the extracted weapon family of the class `job` a soldier is played as, so short and
 *  long bows share a selection; weapon ids are scoped by tribe. */
export function soldierWeaponFamily(
  weapons: readonly WeaponType[],
  entity: SnapshotEntity,
  job: number | undefined,
): number | undefined {
  const tribe = settlerTribeOf(entity);
  if (job === undefined || tribe === undefined) return undefined;
  return weapons.find((weapon) => weapon.jobType === job && weapon.tribeType === tribe)?.mainType;
}
