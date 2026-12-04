import type { Seat } from '@open-northland/data';
import { groupOf } from '@open-northland/editor/players';
import type { GroupId } from '@open-northland/map-format';
import type { Batch } from '../batch.js';

/** What the creates and patches of each batch write that its deletions read: the group each unit
 *  ends in, by unit id (undefined for none), and the seats a new headquarters is created for. */
interface Written {
  readonly groups: Map<string, GroupId | undefined>;
  readonly headquarters: Set<Seat>;
}

const writtenOf = new WeakMap<Batch, Written>();
const membersOf = new WeakMap<Batch, ReadonlyMap<GroupId, number>>();

function written(batch: Batch): Written {
  const known = writtenOf.get(batch);
  if (known !== undefined) return known;
  const made: Written = { groups: new Map(), headquarters: new Set() };
  writtenOf.set(batch, made);
  return made;
}

/** Registers that unit `id` ends the batch in `group`. */
export function writeGroup(batch: Batch, id: string, group: GroupId | undefined): void {
  written(batch).groups.set(id, group);
}

/** Whether an op of the batch already wrote unit `id`'s group. */
export const groupWritten = (batch: Batch, id: string): boolean => written(batch).groups.has(id);

/** Registers that the batch creates a headquarters for `seat`. */
export function writeHeadquarters(batch: Batch, seat: Seat): void {
  written(batch).headquarters.add(seat);
}

export const createsHeadquarters = (batch: Batch, seat: Seat): boolean =>
  written(batch).headquarters.has(seat);

/** How many units each group holds once the batch is applied: read once every op validated, then kept. */
export function membersAfter(batch: Batch): ReadonlyMap<GroupId, number> {
  const known = membersOf.get(batch);
  if (known !== undefined) return known;
  const { groups } = written(batch);
  const members = new Map<GroupId, number>();
  const count = (group: GroupId | undefined) => {
    if (group !== undefined) members.set(group, (members.get(group) ?? 0) + 1);
  };
  const stored = new Set<string>();
  for (const unit of batch.documents.script.units) {
    stored.add(unit.id);
    if (!batch.deleted.has(unit.id)) count(groups.has(unit.id) ? groups.get(unit.id) : groupOf(unit));
  }
  for (const [id, group] of groups) if (!stored.has(id)) count(group);
  membersOf.set(batch, members);
  return members;
}
