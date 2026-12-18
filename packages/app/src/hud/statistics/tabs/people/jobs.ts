import type { ContentSet } from '@open-northland/data';
import { IDLE_JOB, systems } from '@open-northland/sim';
import type { BuildingStaffing } from '../../buildings.js';
import type { SeatPerson } from '../../seat-people.js';

/** What the people tab reads off the content once: whose job folds into which trade, and the posts every
 *  building type offers per trade. */
export interface PeopleIndex {
  /** The trade a job is played as part of: a soldier class's soldier, a hero's hero; a trade itself. */
  readonly professionOf: (jobType: number) => number;
  /** Building type -> trade -> posts one building of the type offers. */
  readonly postsByType: ReadonlyMap<number, ReadonlyMap<number, number>>;
  /** The building types with any post, ascending. */
  readonly postedTypes: readonly number[];
  /** The trades some building employs, less those that gather off the map without needing one (a
   *  collector, a hunter): their people work from a flag and leave its posts empty. */
  readonly postedTrades: ReadonlySet<number>;
}

/** The content rows {@link peopleIndex} reads. */
export interface PeopleContent {
  readonly jobs: readonly {
    readonly typeId: number;
    readonly plays?: { readonly profession: number } | undefined;
    readonly needsWorkHouse?: boolean | undefined;
  }[];
  /** The goods a job gathers off the map (`systems.jobGatherGoods`). */
  readonly gathers?: (jobType: number) => readonly number[];
  readonly buildings: readonly {
    readonly typeId: number;
    readonly workers: readonly { readonly jobType: number; readonly count: number }[];
  }[];
}

export function peopleIndex(content: PeopleContent): PeopleIndex {
  const profession = new Map(content.jobs.map((job) => [job.typeId, job.plays?.profession ?? job.typeId]));
  const professionOf = (jobType: number): number => profession.get(jobType) ?? jobType;
  const fromFlag = new Set(
    content.jobs
      .filter((job) => job.needsWorkHouse !== true && (content.gathers?.(job.typeId).length ?? 0) > 0)
      .map((job) => job.typeId),
  );
  const postsByType = new Map<number, Map<number, number>>();
  const postedTrades = new Set<number>();
  for (const building of content.buildings) {
    if (postsByType.has(building.typeId)) continue;
    const posts = new Map<number, number>();
    for (const slot of building.workers) {
      if (slot.count <= 0) continue;
      const trade = professionOf(slot.jobType);
      posts.set(trade, (posts.get(trade) ?? 0) + slot.count);
      if (!fromFlag.has(trade)) postedTrades.add(trade);
    }
    if (posts.size > 0) postsByType.set(building.typeId, posts);
  }
  return {
    professionOf,
    postsByType,
    postedTypes: [...postsByType.keys()].sort((a, b) => a - b),
    postedTrades,
  };
}

const indexes = new WeakMap<ContentSet, PeopleIndex>();

/** {@link peopleIndex} of `content`, made once per content set. */
export function peopleIndexOf(content: ContentSet): PeopleIndex {
  let index = indexes.get(content);
  if (index === undefined) {
    index = peopleIndex({ ...content, gathers: (jobType) => systems.jobGatherGoods({ content }, jobType) });
    indexes.set(content, index);
  }
  return index;
}

/** The row a person is counted under in the jobs table: a grown man without a trade under {@link IDLE_JOB},
 *  anyone else grown under his trade; null for a woman or a child, who hold none. */
export function jobKeyOf(index: PeopleIndex, person: SeatPerson): number | null {
  switch (person.kind) {
    case 'child':
    case 'woman':
      return null;
    case 'civilian':
      return IDLE_JOB;
    default:
      return person.jobType === null ? IDLE_JOB : index.professionOf(person.jobType);
  }
}

/** A trade's posts at the seat's finished buildings. */
export interface JobPosts {
  readonly staffed: number;
  readonly total: number;
  /** The buildings with a free post for the trade, ascending by id. */
  readonly vacantAt: readonly number[];
}

export interface JobRow {
  /** The trade, or {@link IDLE_JOB} for the men without one. */
  readonly key: number;
  readonly name: string;
  /** The trade's people, ascending by id. */
  readonly people: readonly number[];
  /** Null for a trade no building employs or that gathers from a flag: a builder, a scout, a collector,
   *  the idle men. */
  readonly posts: JobPosts | null;
}

export function vacantOf(row: JobRow): number {
  return row.posts === null ? 0 : row.posts.total - row.posts.staffed;
}

/** Posts filled and offered per trade over `staffing`, a building's post for a trade filled by as many of
 *  its staff as hold that trade, never more than it offers. */
function postsOf(index: PeopleIndex, staffing: readonly BuildingStaffing[]): Map<number, JobPosts> {
  const posts = new Map<number, { staffed: number; total: number; vacantAt: number[] }>();
  for (const building of [...staffing].sort((a, b) => a.id - b.id)) {
    const offered = index.postsByType.get(building.type);
    if (offered === undefined) continue;
    const held = new Map<number, number>();
    for (const job of building.staff) {
      if (job === null) continue;
      const trade = index.professionOf(job);
      held.set(trade, (held.get(trade) ?? 0) + 1);
    }
    for (const [trade, count] of offered) {
      const staffed = Math.min(count, held.get(trade) ?? 0);
      let entry = posts.get(trade);
      if (entry === undefined) {
        entry = { staffed: 0, total: 0, vacantAt: [] };
        posts.set(trade, entry);
      }
      entry.staffed += staffed;
      entry.total += count;
      if (staffed < count) entry.vacantAt.push(building.id);
    }
  }
  return posts;
}

const NO_POSTS: JobPosts = { staffed: 0, total: 0, vacantAt: [] };

/** One row per trade the seat's grown people hold or its buildings offer posts for, by name. */
export function jobRows(
  index: PeopleIndex,
  people: readonly SeatPerson[],
  staffing: readonly BuildingStaffing[],
  nameOf: (key: number) => string,
  compareNames: (a: string, b: string) => number,
): JobRow[] {
  const members = new Map<number, number[]>();
  for (const person of people) {
    const key = jobKeyOf(index, person);
    if (key === null) continue;
    const list = members.get(key);
    if (list === undefined) members.set(key, [person.id]);
    else list.push(person.id);
  }
  const posts = postsOf(index, staffing);
  const offered = [...posts.keys()].filter((trade) => index.postedTrades.has(trade));
  const keys = new Set([...members.keys(), ...offered]);
  return [...keys]
    .map((key) => ({
      key,
      name: nameOf(key),
      people: [...(members.get(key) ?? [])].sort((a, b) => a - b),
      posts: index.postedTrades.has(key) ? (posts.get(key) ?? NO_POSTS) : null,
    }))
    .sort((a, b) => compareNames(a.name, b.name));
}

/** The building a press on a trade's free posts shows after `last`: the next one by id, the first again
 *  after the last; null for a trade without a free post. */
export function nextVacancy(row: JobRow, last: number | null): number | null {
  const at = row.posts?.vacantAt ?? [];
  const next = last === null ? undefined : at.find((id) => id > last);
  return next ?? at[0] ?? null;
}
