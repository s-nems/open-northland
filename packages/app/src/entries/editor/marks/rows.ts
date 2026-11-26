import type { NodeRange } from '../layers/range.js';
import type { MemberMark } from './layer.js';

/** The members of a group by their row. */
export function rowsOf(members: readonly MemberMark[]): ReadonlyMap<number, readonly MemberMark[]> {
  const rows = new Map<number, MemberMark[]>();
  for (const member of members) {
    const row = rows.get(member.hy);
    if (row === undefined) rows.set(member.hy, [member]);
    else row.push(member);
  }
  return rows;
}

/** The members of `rows` that `range` holds: only its rows are read, so a large group costs by what the
 *  view shows. */
export function membersIn(rows: ReadonlyMap<number, readonly MemberMark[]>, range: NodeRange): MemberMark[] {
  const inside: MemberMark[] = [];
  for (let hy = range.y0; hy <= range.y1; hy++)
    for (const member of rows.get(hy) ?? [])
      if (member.hx >= range.x0 && member.hx <= range.x1) inside.push(member);
  return inside;
}
