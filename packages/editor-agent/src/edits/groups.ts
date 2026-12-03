import { addGroup, type GroupKind } from '@open-northland/editor/rules';
import { groupViewsGone } from '@open-northland/editor/texts';
import type { Group } from '@open-northland/map-format';
import type { Batch } from './batch.js';
import type { OpHandler, Validation } from './handler.js';
import { type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  labelText,
  recordThing,
  relabelled,
  roomProblem,
  type ThingRow,
  thingHandler,
  valuePath,
} from './things.js';
import type { User } from './users.js';

const KIND = 'kind';
const NUMBER = 'number';
const GROUP_KINDS: readonly GroupKind[] = ['people', 'vehicles', 'buildings', 'animals'];
const KIND_TEXT = GROUP_KINDS.map((kind) => `"${kind}"`).join(', ');

const isGroupKind = (kind: unknown): kind is GroupKind => GROUP_KINDS.some((each) => each === kind);
const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const value = op.value ?? {};
    const problems = keyProblems(value, [KIND, LABEL], { key: NUMBER, noun: 'group' }, path);
    const kind = value[KIND];
    if (kind === undefined)
      problems.push(problem([...path, KIND], 'missingField', `${KIND} is needed: ${KIND_TEXT}.`));
    else if (!isGroupKind(kind))
      problems.push(
        problem([...path, KIND], 'invalidValue', `got ${sent(kind)}. ${KIND} takes ${KIND_TEXT}.`),
      );
    const label = labelOf(value, path, false);
    if (!label.ok) problems.push(...label.problems);
    const room = roomProblem(batch, 'group', op.index);
    if (room !== null) problems.push(room);
    if (problems.length > 0 || !label.ok || !isGroupKind(kind)) return refused(...problems);
    claimLabel(batch, kinOf('group', kind), id, label.write, op.index);
    const name = label.write.written ? label.write.label : undefined;
    return {
      ok: true,
      apply(draft) {
        const edit = addGroup(draft.script, kind, name);
        if (edit.id !== id) throw new Error(`apply_edits: group ${id} came out as ${edit.id}`);
        draft.script = edit.script;
        recordThing(draft, edit.parts, { type: 'group', id, change: 'created' });
      },
    };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const hint = (key: string) =>
      key === KIND ? 'A group keeps its kind; make a new group for another. ' : '';
    const problems = keyProblems(op.value, [LABEL], { key: NUMBER, noun: 'group' }, path, hint);
    const label = labelOf(op.value, path, true);
    if (!label.ok) problems.push(...label.problems);
    else if (!label.write.written)
      problems.push(problem(path, 'missingField', 'A patch of a group writes its label.'));
    if (problems.length > 0 || !label.ok) return refused(...problems);
    const group = batch.documents.script.groups.find((each) => each.id === id);
    claimLabel(batch, kinOf('group', group?.kind), id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        const before = draft.script;
        draft.script = relabelled(before, id, label.write);
        const same = draft.script === before;
        recordThing(draft, same ? [] : ['rules'], {
          type: 'group',
          id,
          change: same ? 'unchanged' : 'patched',
        });
      },
    };
  },
};

/** The briefing pages that show a person of group `id`, which its deletion would change. */
function pageUsers(id: string, batch: Batch): User[] {
  const group = batch.documents.script.groups.find((each) => each.id === id);
  if (group === undefined) return [];
  const gone = groupViewsGone(batch.map, batch.scope, group);
  const swap = gone?.edit.swaps.find((each) => each.document === 'briefing');
  if (swap === undefined || swap.document !== 'briefing') return [];
  const changed = swap.next.pages.filter((page, at) => page !== swap.base.pages[at]);
  return changed.map((page) => ({ text: `briefing page ${page.id} (a view of it)`, line: false }));
}

const isGroup = (row: ThingRow): row is Group => 'number' in row;

/** Groups: made empty of a kind under the next free number, renamed, deleted with their members left
 *  ungrouped. */
export const GROUP_HANDLER = thingHandler({
  type: 'group',
  target: 'people',
  prefix: 'g',
  named(op) {
    const kind = op.op === 'create' ? op.value?.[KIND] : undefined;
    return isGroupKind(kind) ? { target: kind, kind } : { target: 'people' };
  },
  view: (row) =>
    isGroup(row)
      ? { kind: row.kind, number: row.number, ...(row.label === undefined ? {} : { label: row.label }) }
      : {},
  describe: (row) => (isGroup(row) ? `${row.kind} group no. ${row.number}${labelText(row.label)}` : 'group'),
  create,
  patch,
  users: pageUsers,
});
