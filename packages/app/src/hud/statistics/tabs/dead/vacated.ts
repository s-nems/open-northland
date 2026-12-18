import type { DeathLogEntry } from '@open-northland/sim';
import type { BuildingStaffing } from '../../buildings.js';
import type { PeopleIndex } from '../people/jobs.js';

/** A trade's post at one building that deaths left free and nobody took since. */
export interface VacatedPost {
  /** `<building>:<trade>`. */
  readonly key: string;
  readonly building: number;
  /** The building's type now: an upgrade keeps the building under another type. */
  readonly buildingType: number;
  readonly trade: number;
  /** The dead the free posts stand for, newest first: never more than the posts still free. */
  readonly dead: readonly DeathLogEntry[];
}

/**
 * The posts the dead left that are still free, read against the live staffing: one row per building and
 * trade, newest death first. A death counts while its workplace is a finished building whose type still
 * offers his trade and has fewer of that trade at work than it offers; the row stands for as many of its
 * dead as there are free posts, so a refilled post takes its dead off and a gone building its row. A post
 * that stood free before the death, or emptied again later for another reason, reads as vacated too:
 * the staffing tells free posts, not who left them.
 */
export function vacatedPosts(
  index: Pick<PeopleIndex, 'professionOf' | 'postsByType'>,
  deaths: readonly DeathLogEntry[],
  staffing: readonly BuildingStaffing[],
): VacatedPost[] {
  const buildings = new Map(staffing.map((building) => [building.id, building]));
  const groups = new Map<string, { building: BuildingStaffing; trade: number; dead: DeathLogEntry[] }>();
  for (const entry of deaths) {
    if (entry.workplace === undefined || entry.jobType === null) continue;
    const building = buildings.get(entry.workplace);
    if (building === undefined) continue;
    const trade = index.professionOf(entry.jobType);
    const key = `${building.id}:${trade}`;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, { building, trade, dead: [entry] });
    else group.dead.push(entry);
  }
  const posts: VacatedPost[] = [];
  for (const [key, { building, trade, dead }] of groups) {
    const offered = index.postsByType.get(building.type)?.get(trade) ?? 0;
    const held = building.staff.filter((job) => job !== null && index.professionOf(job) === trade).length;
    const free = Math.min(dead.length, offered - held);
    if (free <= 0) continue;
    posts.push({
      key,
      building: building.id,
      buildingType: building.type,
      trade,
      dead: [...dead].sort((a, b) => b.tick - a.tick).slice(0, free),
    });
  }
  return posts.sort((a, b) => (b.dead[0]?.tick ?? 0) - (a.dead[0]?.tick ?? 0));
}
