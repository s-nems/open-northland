import {
  groupOf,
  removalEffects,
  startsLost,
  tradedGroupsLeft,
  withoutUnitsAndTrades,
} from '@open-northland/editor/players';
import { qualifiedId } from '../../session/index.js';
import type { Batch } from '../batch.js';
import { pageUsers } from '../groups.js';
import type { OpHandler } from '../handler.js';
import { type JsonPath, type Problem, problem } from '../problems.js';
import { scriptUsers } from '../users.js';
import { createsHeadquarters, leavingUnits, membersAfter } from './left.js';

type Unit = Batch['documents']['script']['units'][number];

/** The key and value that consent to a unit's losses, as a refusal quotes them. */
export const LEAVE_EMPTY_KEY = '"uses": "leave_empty"';

/** Whether `unit` is its seat's last headquarters once the batch is applied, its start: the seat
 *  starts without it with the units it owns, as the editor warns its author before. */
export function lastHeadquarters(unit: Unit, batch: Batch): boolean {
  const { isHeadquarters } = batch.ports.content.checks;
  if (unit.kind !== 'building' || !isHeadquarters(unit.house, unit.level)) return false;
  if (createsHeadquarters(batch, unit.seat)) return false;
  const lost = startsLost(batch.documents.script, leavingUnits(batch), isHeadquarters);
  return lost.some((start) => start.seat === unit.seat);
}

/**
 * Why deleting `unit` waits for consent, as the editor asks its author before: it is the last member of
 * a group that rules, plans or pages name, which then finds nobody, or the last headquarters of its seat,
 * which then starts with the units it owns. `"uses": "leave_empty"` deletes it all the same.
 */
function lossProblems(unit: Unit, batch: Batch, path: JsonPath): Problem[] {
  const qualified = (id: string) => qualifiedId(batch.map, batch.scope, id);
  const problems: Problem[] = [];
  const group = groupOf(unit);
  if (group !== undefined && !batch.deleted.has(group) && (membersAfter(batch).get(group) ?? 0) === 0) {
    const users = [...scriptUsers(group, batch), ...pageUsers(group, batch)];
    if (users.length > 0) {
      const named = users.map((user) => user.text).join(', ');
      const message = `${qualified(unit.id)} is the last member of ${qualified(group)}, which ${named} name; without it they find nobody. Write ${LEAVE_EMPTY_KEY} to delete it and keep ${qualified(group)} empty, or keep ${qualified(unit.id)}.`;
      problems.push(problem(path, 'inUse', message));
    }
  }
  if (lastHeadquarters(unit, batch)) {
    const message = `${qualified(unit.id)} is the last headquarters of seat ${unit.seat}, its start; without one the seat starts with the units it owns. Create its new headquarters in this batch, or write ${LEAVE_EMPTY_KEY} to delete it all the same.`;
    problems.push(problem(path, 'inUse', message));
  }
  return problems;
}

/** Deletes a unit as the editor's eraser takes it off, with what names it: family, home, workplace and
 *  crew links, and the trade offers of a group of buildings left without one. Its group stays. */
export const UNIT_DELETE: OpHandler<'delete'> = {
  validate(op, id, batch) {
    const unit = batch.documents.script.units.find((each) => each.id === id);
    if (unit === undefined) throw new Error(`apply_edits: unit ${id} was found but is not stored`);
    if (op.uses !== 'leave_empty')
      batch.deferred.push(() => lossProblems(unit, batch, ['ops', op.index, 'id']));
    return {
      ok: true,
      apply(draft) {
        const qualified = (each: string) => qualifiedId(batch.map, batch.scope, each);
        const ids = new Set([id]);
        const { emptied, links } = removalEffects(draft.script, ids);
        const traded = tradedGroupsLeft(draft.script, ids);
        draft.script = withoutUnitsAndTrades(draft.script, ids);
        draft.parts.add('units');
        if (traded.size > 0) draft.parts.add('rules');
        draft.touched.push({ type: 'unit', id, change: 'deleted' });
        if (links > 0)
          draft.notes.push(
            `${qualified(id)} took ${links} ${links === 1 ? 'link' : 'links'} to it with it (family, home, workplace or crew).`,
          );
        for (const group of traded)
          draft.notes.push(`${qualified(group)} lost its trade offers: no building of it is left.`);
        for (const group of emptied) draft.notes.push(`${qualified(group.id)} has no members left.`);
      },
    };
  },
};
