import { jsonFingerprint } from '@open-northland/data';
import {
  actionRows,
  addLine,
  deleteLine,
  type ListedLine,
  moveActionRow,
  moveCondition,
  ownGroups,
  type PacedEdit,
  setLine,
  withRule,
} from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  LINE_TARGETS,
  type LineField,
  MAX_LIST_ENTRIES,
  NAMED_FORMS,
  RESULT_FIELDS,
  type Rule,
  type RuleId,
  type ScriptDocument,
  storedIn,
} from '@open-northland/map-format';
import { foldedFirst, foldedRepeat } from '../script/index.js';
import { bareId } from '../session/index.js';
import { type Batch, ruleIn } from './batch.js';
import { unknownKeys } from './envelope.js';
import type { LineChange, OpHandler, OpOf, Validation } from './handler.js';
import { checkLine, type LineList } from './lines.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import { firesIdle, noActionsNote } from './rule-value.js';
import { type TextWrite, writeText } from './texts.js';

type TypedLine = ConditionLine | ActionLine;

const opPath = (index: number, ...keys: readonly (string | number)[]): JsonPath => ['ops', index, ...keys];
const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

const FIELDS: Readonly<Record<LineList, Readonly<Record<string, readonly LineField[] | undefined>>>> = {
  conditions: GOAL_FIELDS,
  actions: RESULT_FIELDS,
};

/** `line` as the list's line `addLine` and `setLine` take; a line checked against a list's schema is a
 *  line of that list. */
const listed = (list: LineList, line: TypedLine): ListedLine =>
  list === 'conditions' ? { list, line: line as ConditionLine } : { list, line: line as ActionLine };

/** Why a line op cannot edit rule `id`: a rule the batch creates takes its lines in its create. */
function newRuleProblem(
  op: OpOf<'add_lines' | 'set_fields' | 'remove_line'>,
  id: RuleId,
  batch: Batch,
): Problem | null {
  if (batch.storedRule(id) !== undefined) return null;
  const message = `${id} is new in this batch; write its lines in its create.`;
  return problem(opPath(op.index, 'id'), 'invalidValue', message);
}

/** `foo[3]` as the agent reads it. */
const at = (list: LineList, index: number): string => `${list}[${index}]`;

/** The lines of `rule`'s list as the agent reads and indexes them: the conditions with the folded
 *  interval and pause left out, and the stored index of the agent's first. */
function agentLines(
  rule: Rule,
  list: LineList,
): { readonly lines: readonly TypedLine[]; readonly offset: number } {
  if (list === 'actions') return { lines: rule.actions, offset: 0 };
  const folded = foldedRepeat(rule);
  return { lines: folded.conditions, offset: foldedFirst(folded) };
}

/** How a line op changed the pace of rule `id` from `before` to `after`, the rule it leaves, as the
 *  agent reads it back: what the editor did to the pause on each line, else the new read-back. */
function paceNotes(id: RuleId, before: Rule, after: Rule, pauses: readonly PacedEdit['pause'][]): string[] {
  const was = JSON.stringify(foldedRepeat(before).repeat);
  const now = JSON.stringify(foldedRepeat(after).repeat);
  const reads = `it reads back as repeat ${now}`;
  const said: Readonly<Record<NonNullable<PacedEdit['pause']>, string>> = {
    removed: `${id}: the editor took out its pause for the new time condition; ${reads}.`,
    added: `${id} lost its last time condition and got the default pause: ${reads}.`,
    unpaced: `${id} now repeats with no time condition and fires at every check while its conditions hold.`,
  };
  const notes = pauses.flatMap((pause) => (pause === null ? [] : [said[pause]]));
  return notes.length === 0 && was !== now ? [`${id}: ${reads}, was ${was}.`] : notes;
}

/** What a validated line op leaves: the rule, what to tell, and the texts its inline texts write. */
interface LineOutcome {
  readonly rule: Rule;
  readonly notes: readonly string[];
  readonly texts: readonly TextWrite[];
  readonly lines: readonly LineChange[];
}

/** Each line's fingerprint by the line object, which the rules a batch's line ops copy share. */
const lineKeys = new WeakMap<object, string>();

function lineKey(line: object): string {
  const known = lineKeys.get(line);
  if (known !== undefined) return known;
  const key = jsonFingerprint(line);
  lineKeys.set(line, key);
  return key;
}

const sameLines = (a: readonly object[], b: readonly object[]): boolean =>
  a.length === b.length && a.every((line, at) => line === b[at] || lineKey(line) === lineKey(b[at] ?? {}));

/** Whether rules `a` and `b` read alike, compared line by line rather than whole. */
function sameRule(a: Rule, b: Rule): boolean {
  if (a === b) return true;
  const { conditions: aConditions, actions: aActions, ...aHead } = a;
  const { conditions: bConditions, actions: bActions, ...bHead } = b;
  return (
    sameLines(aConditions, bConditions) &&
    sameLines(aActions, bActions) &&
    jsonFingerprint(aHead) === jsonFingerprint(bHead)
  );
}

/** Takes the rule a line op leaves into the batch's line draft, and the edit that writes it. */
function settled(
  batch: Batch,
  id: RuleId,
  script: ScriptDocument,
  outcome: Omit<LineOutcome, 'rule'>,
): Validation {
  batch.lineDraft.script = script;
  const rule = ruleIn(script, id);
  const stored = batch.storedRule(id)?.rule;
  if (rule === undefined || stored === undefined)
    throw new Error(`apply_edits: rule ${id} left the line draft`);
  batch.written.set(id, rule);
  const same = sameRule(rule, stored);
  return {
    ok: true,
    apply(draft) {
      draft.script = withRule(draft.script, id, () => (same ? stored : rule));
      if (!same) draft.parts.add('rules');
      const change = same ? 'unchanged' : 'patched';
      draft.touched.push({ type: 'rule', id, change, before: stored, lines: outcome.lines });
      draft.notes.push(...outcome.notes);
      for (const text of outcome.texts) writeText(draft, text);
    },
  };
}

/** The field values `expect` names, its ids resolved as stored lines hold them. */
function expectedValue(field: LineField, value: unknown, batch: Batch): unknown {
  if (LINE_TARGETS[field.value] === undefined || typeof value !== 'string' || NAMED_FORMS.has(value))
    return value;
  const bare = bareId(batch.scope, value);
  return bare.ok ? bare.id : value;
}

/** Whether `line` is the line `expect` describes: its kind and every other field it names. */
function matches(
  expect: Readonly<Record<string, unknown>>,
  line: TypedLine,
  list: LineList,
  batch: Batch,
): boolean {
  if (line.kind !== expect.kind) return false;
  const fields = FIELDS[list][line.kind] ?? [];
  return Object.entries(expect).every(([key, value]) => {
    if (key === 'kind') return true;
    const field = fields.find((each) => each.name === key);
    return (
      field !== undefined &&
      JSON.stringify(expectedValue(field, value, batch)) === JSON.stringify(storedIn(line, field))
    );
  });
}

/** Why `expect` cannot describe a line of `list`: no kind, a kind the list lacks, or a key no field of
 *  the kind. */
function expectShapeProblems(
  expect: Readonly<Record<string, unknown>>,
  list: LineList,
  path: JsonPath,
): Problem[] {
  const { kind } = expect;
  if (typeof kind !== 'string') {
    return [
      problem(
        [...path, 'kind'],
        'missingField',
        `got ${sent(kind)}. expect names the line's kind: {"kind": ..., fields}.`,
      ),
    ];
  }
  const fields = FIELDS[list][kind];
  if (fields === undefined) {
    return [
      problem(
        [...path, 'kind'],
        'unknownKind',
        `got "${kind}", which is no kind of ${list}; search_catalogue in "${list}" lists them.`,
      ),
    ];
  }
  return unknownKeys(
    expect,
    ['kind', ...fields.map((field) => field.name)],
    path,
    () => `A ${kind} line has no such field. `,
  );
}

/** The line a guarded op addresses: found at `index` of the rule as the batch's earlier line ops
 *  leave it, matching `expect`, and the first line of its action row; or why not. */
function guardedLine(
  op: OpOf<'set_fields' | 'remove_line'>,
  id: RuleId,
  batch: Batch,
):
  | { readonly rule: Rule; readonly line: TypedLine; readonly stored: number }
  | { readonly problems: Problem[] } {
  const { list, line: index, expect } = op;
  const fresh = newRuleProblem(op, id, batch);
  if (fresh !== null) return { problems: [fresh] };
  const shape = expectShapeProblems(expect, list, opPath(op.index, 'expect'));
  if (shape.length > 0) return { problems: shape };
  const rule = ruleIn(batch.lineDraft.script, id);
  if (rule === undefined)
    return { problems: [problem(opPath(op.index, 'id'), 'unknownId', `got "${op.id}".`)] };
  const { lines, offset } = agentLines(rule, list);
  const hint = (): string => {
    const elsewhere = lines.findIndex((line, other) => other !== index && matches(expect, line, list, batch));
    return elsewhere < 0 ? '' : ` A line matching expect stands at ${at(list, elsewhere)}.`;
  };
  const line = lines[index];
  if (line === undefined) {
    const message = `got ${index}; ${id} has ${lines.length} ${list} (indexes 0..${lines.length - 1}).${hint()}`;
    return { problems: [problem(opPath(op.index, 'index'), 'noLine', message)] };
  }
  if (!matches(expect, line, list, batch)) {
    const message = `${at(list, index)} of ${id} is ${JSON.stringify(line)}, not the line expect describes.${hint()}`;
    return { problems: [problem(opPath(op.index, 'expect'), 'lineMismatch', message)] };
  }
  if (list === 'actions') {
    const row = actionRows(rule.actions, ownGroups(batch.lineDraft.script)).find(
      (each) => each.index <= index && index < each.index + each.count,
    );
    if (row !== undefined && row.index !== index) {
      const message = `${at(list, index)} continues the row that starts at ${at(list, row.index)}; address the row by its first line, index ${row.index}.`;
      return { problems: [problem(opPath(op.index, 'index'), 'continuationLine', message)] };
    }
  }
  return { rule, line, stored: index + offset };
}

/** The stored index of `line` in `list` of stored rule `id`, where it still stands there; the home an
 *  inline text may write over. */
function homeOf(batch: Batch, id: RuleId, list: LineList, line: TypedLine) {
  const stored = batch.storedRule(id)?.rule;
  const lines: readonly TypedLine[] = stored === undefined ? [] : stored[list];
  const index = lines.indexOf(line);
  return index < 0 ? undefined : { kind: 'line' as const, rule: id, list, index };
}

/** `set_fields`: named fields of one line, the line guarded by `expect` and checked as a written one. */
export const SET_FIELDS: OpHandler<'set_fields'> = {
  validate(op, id, batch) {
    const ruleId = id as RuleId;
    const problems: Problem[] = [];
    if ('kind' in op.set) {
      const message = `set_fields keeps the line's kind; remove_line it and add_lines the new one.`;
      problems.push(problem(opPath(op.index, 'set', 'kind'), 'invalidValue', message));
    }
    if (Object.keys(op.set).length === 0) {
      problems.push(
        problem(opPath(op.index, 'set'), 'missingField', 'set names at least one field and its new value.'),
      );
    }
    const found = guardedLine(op, ruleId, batch);
    if ('problems' in found) problems.push(...found.problems);
    if (problems.length > 0 || 'problems' in found) return refused(...problems);
    const { rule, line, stored } = found;
    const checked = checkLine(
      {
        raw: { ...line, ...op.set },
        path: opPath(op.index, 'set'),
        list: op.list,
        previous: line,
        home: homeOf(batch, ruleId, op.list, line),
        written: op.set,
      },
      batch,
    );
    if (checked.line === null) return refused(...checked.problems);
    const edit = setLine(batch.lineDraft.script, ruleId, stored, listed(op.list, checked.line));
    const after = ruleIn(edit.script, ruleId) ?? rule;
    const change: LineChange = {
      kind: 'set',
      index: op.line,
      before: listed(op.list, line),
      after: listed(op.list, checked.line),
    };
    return settled(batch, ruleId, edit.script, {
      notes: paceNotes(ruleId, rule, after, []),
      texts: checked.texts,
      lines: [change],
    });
  },
};

/** `remove_line`: one line, guarded by `expect`; the first line of an action row takes the row. */
export const REMOVE_LINE: OpHandler<'remove_line'> = {
  validate(op, id, batch) {
    const ruleId = id as RuleId;
    const found = guardedLine(op, ruleId, batch);
    if ('problems' in found) return refused(...found.problems);
    const { rule, line, stored } = found;
    const edit = deleteLine(batch.lineDraft.script, ruleId, op.list, stored);
    const after = ruleIn(edit.script, ruleId) ?? rule;
    const gone = rule[op.list].length - after[op.list].length;
    const notes = paceNotes(ruleId, rule, after, [edit.pause]);
    const rest = gone - 1;
    const continuing = rest === 1 ? 'the line that continues' : `the ${rest} lines that continue`;
    if (rest > 0) notes.unshift(`${ruleId}: ${at(op.list, op.line)} was removed with ${continuing} its row.`);
    if (op.list === 'actions' && after.actions.length === 0 && firesIdle(after))
      notes.push(noActionsNote(ruleId, after));
    const change: LineChange = { kind: 'remove', index: op.line, line: listed(op.list, line), count: gone };
    return settled(batch, ruleId, edit.script, { notes, texts: [], lines: [change] });
  },
};

/** Each line `wrote` added to `before`, at its agent index in `after`: a line equal to one already
 *  there takes the first index of its kind no earlier line took. */
function addedChanges(before: Rule, after: Rule, wrote: readonly ListedLine[]): LineChange[] {
  const fresh = new Map<LineList, number[]>();
  for (const list of ['conditions', 'actions'] as const) {
    const held = new Map<string, number>();
    for (const line of agentLines(before, list).lines) {
      const key = lineKey(line);
      held.set(key, (held.get(key) ?? 0) + 1);
    }
    fresh.set(
      list,
      agentLines(after, list).lines.flatMap((line, index) => {
        const key = lineKey(line);
        const count = held.get(key) ?? 0;
        held.set(key, count - 1);
        return count > 0 ? [] : [index];
      }),
    );
  }
  return wrote.map((line) => {
    const indexes = fresh.get(line.list) ?? [];
    const lines = agentLines(after, line.list).lines;
    const key = lineKey(line.line);
    const at = indexes.findIndex((index) => lineKey(lines[index] ?? {}) === key);
    const [index = -1] = at < 0 ? [] : indexes.splice(at, 1);
    return { kind: 'add', index, line, count: 1 };
  });
}

/** Where `add_lines` with `at` puts its lines: the stored index the next one goes to. */
interface Placing {
  next: number;
}

/** Moves the line `addLine` put at `from` to `placing.next`, through the editor's own moves. */
function placed(
  script: ScriptDocument,
  id: RuleId,
  list: LineList,
  from: number,
  placing: Placing,
  path: JsonPath,
): { readonly script: ScriptDocument } | Problem {
  const target = placing.next;
  if (list === 'conditions') {
    placing.next += 1;
    if (from === target) return { script };
    const moved = moveCondition(script, id, from, target);
    if (moved !== null) return moved;
    const message = `the line cannot go to conditions[${target}]: the pause of a repeating rule stays last and its interval first. Leave at out.`;
    return problem(path, 'paceOrder', message);
  }
  const own = ownGroups(script);
  const actions = ruleIn(script, id)?.actions ?? [];
  const row = actionRows(actions, own).find((each) => each.index === from);
  if (row === undefined) {
    const message = `the line joins the row before it as its equipment; add it without at.`;
    return problem(path, 'continuationLine', message);
  }
  placing.next += row.count;
  if (from === target) return { script };
  const rest = [...actions.slice(0, from), ...actions.slice(from + row.count)];
  const rows = actionRows(rest, own);
  const place = target === rest.length ? rows.length : rows.findIndex((each) => each.index === target);
  if (place < 0) {
    const message = `actions[${target}] continues a row; at names the first line of a row, or the end.`;
    return problem(path, 'continuationLine', message);
  }
  return moveActionRow(script, id, from, place) ?? { script };
}

/** Why `at` cannot place lines of `list` in `rule`: past the end, or inside an action row. */
function atProblem(
  rule: Rule,
  list: LineList,
  written: number,
  own: ReturnType<typeof ownGroups>,
  path: JsonPath,
) {
  const { lines } = agentLines(rule, list);
  if (written > lines.length) {
    return problem(
      path,
      'invalidValue',
      `got ${written}; at takes 0..${lines.length} for the ${list} of ${rule.id}.`,
    );
  }
  if (list === 'conditions' || written === lines.length) return null;
  const row = actionRows(rule.actions, own).find(
    (each) => each.index <= written && written < each.index + each.count,
  );
  if (row === undefined || row.index === written) return null;
  const message = `actions[${written}] continues the row that starts at actions[${row.index}]; at names the first line of a row.`;
  return problem(path, 'continuationLine', message);
}

/** `add_lines`: conditions and actions written through the editor's own add, which minds the pause,
 *  in front of line `at` where given. */
export const ADD_LINES: OpHandler<'add_lines'> = {
  validate(op, id, batch) {
    const ruleId = id as RuleId;
    const lists = (['conditions', 'actions'] as const).flatMap((list) => {
      const raw = op[list];
      return raw === undefined || raw.length === 0 ? [] : [{ list, raw }];
    });
    const [only] = lists;
    if (only === undefined) {
      return refused(
        problem(opPath(op.index), 'missingField', 'add_lines needs conditions, actions or both.'),
      );
    }
    const fresh = newRuleProblem(op, ruleId, batch);
    if (fresh !== null) return refused(fresh);
    const rule = ruleIn(batch.lineDraft.script, ruleId);
    if (rule === undefined) return refused(problem(opPath(op.index, 'id'), 'unknownId', `got "${op.id}".`));
    const own = ownGroups(batch.lineDraft.script);
    let placing: Placing | null = null;
    if (op.at !== undefined) {
      if (lists.length > 1) {
        const message = 'at places the lines of one list; send conditions and actions in two add_lines ops.';
        return refused(problem(opPath(op.index, 'at'), 'invalidValue', message));
      }
      const wrong = atProblem(rule, only.list, op.at, own, opPath(op.index, 'at'));
      if (wrong !== null) return refused(wrong);
      placing = { next: op.at + agentLines(rule, only.list).offset };
    }
    const problems: Problem[] = [];
    const texts: TextWrite[] = [];
    const pauses: PacedEdit['pause'][] = [];
    const wrote: ListedLine[] = [];
    let script = batch.lineDraft.script;
    for (const { list, raw } of lists) {
      for (const [index, written] of raw.entries()) {
        const path = opPath(op.index, list, index);
        const checked = checkLine({ raw: written, path, list }, batch);
        if (checked.line === null) {
          problems.push(...checked.problems);
          continue;
        }
        if (problems.length > 0) continue;
        const before = ruleIn(script, ruleId) ?? rule;
        if (before[list].length >= MAX_LIST_ENTRIES) {
          problems.push(
            problem(
              path,
              'listFull',
              `${ruleId} holds ${MAX_LIST_ENTRIES} ${list}, as many as a rule takes.`,
            ),
          );
          continue;
        }
        const added = addLine(script, ruleId, listed(list, checked.line));
        if (added.refused === 'oneInterval') {
          const repeat = JSON.stringify(foldedRepeat(before).repeat);
          const message = `${ruleId} repeats on an interval (repeat ${repeat}); a second timePassed would turn it into a plain condition. Change the interval with a patch of repeat.`;
          problems.push(problem(path, 'oneInterval', message));
          continue;
        }
        const after = ruleIn(added.script, ruleId) ?? before;
        pauses.push(added.pause);
        texts.push(...checked.texts);
        wrote.push(listed(list, checked.line));
        script = added.script;
        if (placing === null) continue;
        const from = (after[list] as readonly TypedLine[]).indexOf(checked.line);
        const moved = placed(script, ruleId, list, from, placing, path);
        if ('code' in moved) problems.push(moved);
        else script = moved.script;
      }
    }
    if (problems.length > 0) return refused(...problems);
    const after = ruleIn(script, ruleId) ?? rule;
    const notes = paceNotes(ruleId, rule, after, pauses);
    const lines = addedChanges(rule, after, wrote);
    return settled(batch, ruleId, script, { notes, texts, lines });
  },
};
