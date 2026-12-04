import { UNTAGGED_GROUP_NUMBER } from '@open-northland/data';
import type { Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, rowReachLeft, rowReachRight } from '../../nav/halfcell.js';
import { type MissionKind, missionMembers, missionPoint, someMissionMember } from './targets.js';

interface PointRow {
  readonly hy: number;
  readonly columns: number[];
}

/** Whether some unit of group `a` stands within `range` of some unit of group `b`. The metric is
 *  symmetric, so one side is indexed and the other walked to its first match. The untagged of a kind,
 *  nearly the whole kind, is indexed only when both sides are untagged. A group near itself needs one
 *  member placed. */
export function missionGroupsNear(world: World, a: MissionGroup, b: MissionGroup, range: number): boolean {
  if (range < 0) return false;
  if (a.kind === b.kind && a.id === b.id) {
    return someMissionMember(world, a.kind, a.id, (e) => missionPoint(world, e) !== undefined);
  }
  const [indexed, walked] =
    b.id === UNTAGGED_GROUP_NUMBER && a.id !== UNTAGGED_GROUP_NUMBER ? [a, b] : [b, a];
  const near = nearAny(world, missionMembers(world, indexed.kind, indexed.id), range);
  return near !== undefined && someMissionMember(world, walked.kind, walked.id, near);
}

/** A script's group: the units of one kind a mission object id names. */
export interface MissionGroup {
  readonly kind: MissionKind;
  readonly id: number;
}

/** A check-local position index of `targets`: whether an entity stands within `range` of one of them,
 *  or undefined when none stands on the map. Moving humans cannot use the standing-entity region
 *  cache. A human aboard is found where its carrier stands. */
export function nearAny(
  world: World,
  targets: Iterable<Entity>,
  range: number,
): ((e: Entity) => boolean) | undefined {
  if (range < 0) return undefined;
  const columnsByRow = new Map<number, Set<number>>();
  for (const e of targets) {
    const at = missionPoint(world, e);
    if (at === undefined) continue;
    let columns = columnsByRow.get(at.hy);
    if (columns === undefined) {
      columns = new Set();
      columnsByRow.set(at.hy, columns);
    }
    columns.add(at.hx);
  }
  const rows: PointRow[] = [...columnsByRow].map(([hy, columns]) => ({
    hy,
    columns: [...columns].sort((a, b) => a - b),
  }));
  rows.sort((a, b) => a.hy - b.hy);
  if (rows.length === 0) return undefined;
  return (e) => {
    const at = missionPoint(world, e);
    return at !== undefined && nearRows(rows, at, range);
  };
}

function nearRows(rows: readonly PointRow[], at: HalfCellNode, range: number): boolean {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((rows[mid]?.hy ?? Number.POSITIVE_INFINITY) < at.hy - range) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < rows.length; i++) {
    const row = rows[i];
    if (row === undefined || row.hy > at.hy + range) break;
    const left = rowReachLeft(at, row.hy, range);
    const right = rowReachRight(at, row.hy, range);
    if (columnInRange(row.columns, left, right)) return true;
  }
  return false;
}

function columnInRange(columns: readonly number[], left: number, right: number): boolean {
  let lo = 0;
  let hi = columns.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((columns[mid] ?? Number.POSITIVE_INFINITY) < left) lo = mid + 1;
    else hi = mid;
  }
  const column = columns[lo];
  return column !== undefined && column <= right;
}
