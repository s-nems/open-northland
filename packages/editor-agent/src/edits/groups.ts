import { KEEP_GROUP_NUMBER } from '@open-northland/data';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import { groupOf } from '@open-northland/editor/players';
import { addGroup, type GroupKind } from '@open-northland/editor/rules';
import { groupViewsGone } from '@open-northland/editor/texts';
import {
  type BriefingDocument,
  GROUP_ID_PREFIXES,
  type Group,
  type GroupId,
  type UnitId,
} from '@open-northland/map-format';
import { perSeatText } from '../reads/thing-rows.js';
import { scopeName, splitQualified } from '../session/index.js';
import { type Batch, GROUP_KINDS, isGroupKind, scopeProblem } from './batch.js';
import type { ParsedOp } from './envelope.js';
import type { Draft, OpHandler, Validation } from './handler.js';
import { type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  labelText,
  PER_SEAT,
  perSeatOf,
  recordThing,
  roomProblem,
  type ThingRow,
  thingHandler,
  valuePath,
  writePerSeat,
} from './things.js';
import { groupWritten, writeGroup } from './units/left.js';
import { regroup } from './units/patch.js';
import { MEMBER_GROUPS } from './units/value.js';
import type { User } from './users.js';

const KIND = 'kind';
const NUMBER = 'number';
const MEMBERS = 'members';
const KIND_TEXT = GROUP_KINDS.map((kind) => `"${kind}"`).join(', ');

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

/** The placed units `written` names as a group's members, each checked as a unit's group patch checks
 *  it: a unit the scope holds and the batch keeps, of the kind the group takes, its group written by no
 *  other op of the batch. Undefined where any is refused. */
function membersIn(
  written: unknown,
  kind: GroupKind,
  path: readonly (string | number)[],
  batch: Batch,
  problems: Problem[],
): readonly UnitId[] | undefined {
  const at = [...path, MEMBERS];
  if (!Array.isArray(written)) {
    problems.push(
      problem(at, 'invalidValue', `got ${sent(written)}. ${MEMBERS} takes a list of placed unit ids.`),
    );
    return undefined;
  }
  const before = problems.length;
  const members: UnitId[] = [];
  for (const [index, raw] of written.entries()) {
    const where = [...at, index];
    const split = typeof raw === 'string' ? splitQualified(raw) : null;
    if (typeof raw === 'string' && split !== null && split.scope !== scopeName(batch.scope)) {
      problems.push(scopeProblem(batch, raw, where, 'reference'));
      continue;
    }
    const bare = split?.id ?? raw;
    const unit = batch.documents.script.units.find((each) => each.id === bare);
    if (unit === undefined || batch.deleted.has(unit.id)) {
      const message = `got ${sent(raw)}. ${MEMBERS} takes unit ids the map holds (find_things kinds ["units"]); a unit this batch creates joins by its own group field.`;
      problems.push(problem(where, 'unknownId', message));
    } else if (MEMBER_GROUPS[unit.kind] !== kind) {
      const joins = MEMBER_GROUPS[unit.kind];
      const message = `got "${unit.id}", a ${unit.kind}, which ${joins === null ? 'joins no group' : `joins a ${joins} group`}; a ${kind} group takes ${kind}.`;
      problems.push(problem(where, 'wrongKind', message));
    } else if (members.includes(unit.id) || groupWritten(batch, unit.id)) {
      const message = `got "${unit.id}" again: another op of this batch writes its group too. Write each unit's group once.`;
      problems.push(problem(where, 'invalidValue', message));
    } else members.push(unit.id);
  }
  return problems.length > before ? undefined : members;
}

/** Writes the group of each unit `members` holds, and on a patch takes the group's stored members it
 *  leaves out of it, never a unit another op of the batch put there; one row per unit whose group changed. */
function applyMembers(draft: Draft, batch: Batch, group: GroupId, members: readonly UnitId[]): void {
  const stored = new Set(
    batch.documents.script.units.filter((unit) => groupOf(unit) === group).map((unit) => unit.id),
  );
  const leaving = draft.script.units.filter(
    (unit) => stored.has(unit.id) && groupOf(unit) === group && !members.includes(unit.id),
  );
  const moves = [
    ...leaving.map((unit) => ({ id: unit.id, to: undefined })),
    ...members.map((id) => ({ id, to: group })),
  ];
  for (const { id, to } of moves) {
    const row = regroup(draft, id, to, batch);
    if (row !== null) draft.touched.push({ type: 'unit', id, change: 'patched', rows: [row] });
  }
  draft.parts.add('units');
}

/** Registers the group every unit a group op names or takes out ends the batch in. */
function claimMembers(batch: Batch, group: GroupId, members: readonly UnitId[], patching: boolean): void {
  if (patching)
    for (const unit of batch.documents.script.units)
      if (groupOf(unit) === group && !members.includes(unit.id) && !groupWritten(batch, unit.id))
        writeGroup(batch, unit.id, undefined);
  for (const id of members) writeGroup(batch, id, group);
}

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const value = op.value ?? {};
    const problems = keyProblems(
      value,
      [KIND, LABEL, MEMBERS, PER_SEAT],
      { key: NUMBER, noun: 'group' },
      path,
    );
    const perSeat = perSeatOf(value, path);
    if (!perSeat.ok) problems.push(perSeat.problem);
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
    const written = value[MEMBERS];
    const members =
      written === undefined || !isGroupKind(kind) ? [] : membersIn(written, kind, path, batch, problems);
    if (problems.length > 0 || !label.ok || !perSeat.ok || !isGroupKind(kind) || members === undefined)
      return refused(...problems);
    claimLabel(batch, { type: 'group', kin: kinOf('group', kind) }, id, label.write, op.index);
    // A new group's id is a group id of the script.
    const group = id as GroupId;
    claimMembers(batch, group, members, false);
    return {
      ok: true,
      apply(draft) {
        const edit = addGroup(draft.script, kind, undefined, NUMBERED_APART[kind]);
        if (edit.id !== id) throw new Error(`apply_edits: group ${id} came out as ${edit.id}`);
        draft.script = edit.script;
        writePerSeat(draft, id, perSeat.perSeat);
        recordThing(draft, edit.parts, { type: 'group', id, change: 'created' });
        if (members.length > 0) applyMembers(draft, batch, group, members);
      },
    };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const hint = (key: string) =>
      key === KIND ? 'A group keeps its kind; make a new group for another. ' : '';
    const problems = keyProblems(
      op.value,
      [LABEL, MEMBERS, PER_SEAT],
      { key: NUMBER, noun: 'group' },
      path,
      hint,
    );
    const label = labelOf(op.value, path, true);
    const perSeat = perSeatOf(op.value, path);
    if (!perSeat.ok) problems.push(perSeat.problem);
    const stored = batch.documents.script.groups.find((each) => each.id === id);
    const written = op.value[MEMBERS];
    const members =
      written === undefined || stored === undefined
        ? null
        : membersIn(written, stored.kind, path, batch, problems);
    if (!label.ok) problems.push(...label.problems);
    else if (!label.write.written && written === undefined && perSeat.ok && perSeat.perSeat === undefined)
      problems.push(
        problem(
          path,
          'missingField',
          'A patch of a group writes its label, its members or perSeat: {"label": ...}, {"members": [unit ids]}, {"perSeat": true}.',
        ),
      );
    if (problems.length > 0 || !label.ok || !perSeat.ok || members === undefined) return refused(...problems);
    claimLabel(batch, { type: 'group', kin: kinOf('group', stored?.kind) }, id, label.write, op.index);
    // A stored group's id is a group id of the script.
    const group = id as GroupId;
    if (members !== null) claimMembers(batch, group, members, true);
    return {
      ok: true,
      apply(draft) {
        const before = draft.script;
        writePerSeat(draft, id, perSeat.perSeat);
        // The label step writes the label and reports it changed.
        const changed = draft.script !== before;
        recordThing(draft, changed ? ['rules'] : [], {
          type: 'group',
          id,
          change: changed ? 'patched' : 'unchanged',
        });
        if (members !== null) applyMembers(draft, batch, group, members);
      },
    };
  },
};

/** The scope's briefing pages as the batch leaves them: the stored ones it keeps, each as a create or
 *  replace writes it, and the ones it creates. */
function pagesAfter(batch: Batch): BriefingDocument {
  const { briefing } = batch.documents;
  const stored = new Set(briefing.pages.map((page) => page.id));
  const kept = briefing.pages
    .filter((page) => !batch.deleted.has(page.id))
    .map((page) => batch.pages.get(page.id) ?? page);
  const created = [...batch.pages.values()].filter((page) => !stored.has(page.id));
  return { ...briefing, pages: [...kept, ...created] };
}

/** The briefing pages that show a person of group `id` once the batch is applied, which its deletion
 *  would change. */
export function pageUsers(id: string, batch: Batch): User[] {
  const group = batch.documents.script.groups.find((each) => each.id === id);
  if (group === undefined) return [];
  const held = scopeOf(batch.map, batch.scope);
  const next = { ...held, briefing: pagesAfter(batch) };
  const map: MapContent = {
    ...batch.map,
    main: batch.scope === null ? next : batch.map.main,
    subMaps: new Map(
      [...batch.map.subMaps].map(([each, scope]) => [each, each === batch.scope ? next : scope]),
    ),
  };
  const gone = groupViewsGone(map, batch.scope, group);
  const swap = gone?.edit.swaps.find((each) => each.document === 'briefing');
  if (swap === undefined || swap.document !== 'briefing') return [];
  const changed = swap.next.pages.filter((page, at) => page !== swap.base.pages[at]);
  return changed.map((page) => ({ text: `briefing page ${page.id} (a view of it)`, line: false }));
}

const isGroup = (row: ThingRow): row is Group => 'kind' in row && isGroupKind(row.kind);

/** The kind a group create makes: the one its value names, else people, whose refusal it earns. */
const createdKind = (op: ParsedOp): GroupKind => {
  const kind = op.op === 'create' ? op.value?.[KIND] : undefined;
  return isGroupKind(kind) ? kind : DEFAULT_KIND;
};
const DEFAULT_KIND: GroupKind = 'people';

/**
 * The kinds whose numbers a new group of each kind keeps clear of: a ship's commander carries his
 * vehicle's number as his people group, so a people group never shares a number with a vehicles group.
 */
const NUMBERED_APART: Readonly<Record<GroupKind, readonly GroupKind[]>> = {
  people: ['vehicles'],
  vehicles: ['people'],
  buildings: [],
  animals: [],
};

/** Groups: made empty of a kind under the next free number its id carries, renamed, deleted with their
 *  members left ungrouped. */
export const GROUP_HANDLER = thingHandler({
  type: 'group',
  target: 'people',
  ids: {
    newId(op, documents) {
      const kind = createdKind(op);
      const kinds = [kind, ...NUMBERED_APART[kind]];
      return {
        prefix: GROUP_ID_PREFIXES[kind],
        taken: () =>
          documents.script.groups.filter((group) => kinds.includes(group.kind)).map((group) => group.id),
        space: [...kinds].sort().join('+'),
        skip: KEEP_GROUP_NUMBER,
      };
    },
  },
  named(op) {
    const kind = op.op === 'create' ? op.value?.[KIND] : undefined;
    return isGroupKind(kind) ? { target: kind, kind } : { target: 'people' };
  },
  view: (row) =>
    isGroup(row)
      ? {
          kind: row.kind,
          ...(row.label === undefined ? {} : { label: row.label }),
          ...(row.perSeat === undefined ? {} : { [PER_SEAT]: row.perSeat }),
        }
      : {},
  describe: (row) => (isGroup(row) ? `${row.kind} group${labelText(row.label)}${perSeatText(row)}` : 'group'),
  create,
  patch,
  users: pageUsers,
});
