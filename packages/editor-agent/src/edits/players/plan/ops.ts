import type { Seat } from '@open-northland/data';
import {
  addCondition,
  addTask,
  CONDITION_KINDS,
  type ConditionKind,
  isPlanFlag,
  type PlanChange,
  type PlanCondition,
  type PlanTask,
  type RowDefaults,
  refUsers,
  removeCondition,
  removeTask,
  setSignal,
  TASK_KINDS,
  type TaskKind,
} from '@open-northland/editor/players';
import {
  type ComputerSeat,
  type ConditionRef,
  conditionRef,
  conditionSlot,
  idNumber,
  PATROL_POINTS_MAX,
  PATROL_POINTS_MIN,
  type SignalId,
} from '@open-northland/map-format';
import type { Batch } from '../../batch.js';
import { BATCH_NAME, type RowOpName } from '../../envelope.js';
import type { OpHandler, OpOf, Validation } from '../../handler.js';
import { type JsonPath, type Problem, problem, sent } from '../../problems.js';
import { valuePath } from '../../things.js';
import {
  batchSignal,
  conditionNames,
  notOfferedProblem,
  type SeatDraft,
  seatDraft,
  seatOf,
  seatTribe,
  seatTribeNote,
  signalsText,
  takesSeatTribe,
} from './state.js';
import { parseCondition, parseTask, type RefScope, resolveRow, rowProblems } from './values.js';
import { planWrite, withNotes } from './write.js';

type List = 'conditions' | 'tasks';

/** Keys the server assigns or a row keeps, which no row op writes. */
const ID = 'id';
const KIND = 'kind';
const LABEL = 'label';
const SIGNAL = 'signal';
const SOLDIERS = 'soldiers';

/** The editor's refusals of a row edit as the agent's codes and words. */
function refusalProblem(
  change: Exclude<PlanChange, { readonly plan: ComputerSeat }>,
  path: JsonPath,
): Problem {
  switch (change.refused) {
    case 'slotsFull':
      return problem(path, 'noFreeSlot', 'Every condition slot of the plan is held.');
    case 'tasksFull':
      return problem(path, 'listFull', 'The plan holds as many tasks as the format takes.');
    case 'nameLong':
      return problem(path, 'tooLong', 'The label is longer than the format takes.');
    case 'nameTaken':
      return problem(path, 'labelTaken', `Another condition of the plan is named "${change.name}".`);
    case 'combinedFull':
    case 'combinedLast':
      return problem(path, 'listFull', 'A combined condition joins one to ten conditions.');
    case 'pointsFull':
    case 'pointsLast':
      return problem(
        path,
        'listFull',
        `A patrol walks through ${PATROL_POINTS_MIN} to ${PATROL_POINTS_MAX} points.`,
      );
  }
}

/** The editor's defaults for a new row of `seat`'s plan: the seat's tribe, its first rival, no job or
 *  good, so a spawn task or a stock condition must name one, the signal a signal condition waits for and
 *  the script's first counter. */
function defaultsOf(batch: Batch, seat: Seat, signal: SignalId | null): RowDefaults {
  const other = batch.documents.script.seats.find((entry) => entry.seat !== seat)?.seat ?? seat;
  const counter = batch.documents.script.counters?.[0]?.id ?? null;
  return { seat, other, tribe: seatTribe(batch, seat), job: '', good: '', house: '', signal, counter };
}

/** The soldier cap that stands for none, as the editor's plan tab writes it. */
const NO_CAP = 0;

/** `row` with the fields of `written` over it: a soldiers' object merged into the row's, a cap of 0
 *  and a flag of false taken off, as the format writes a flag only while it is on, an empty label taken
 *  off. */
function merged(
  row: PlanCondition | PlanTask,
  written: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...row, ...written };
  const soldiers: unknown = Reflect.get(row, SOLDIERS);
  const writtenSoldiers = written[SOLDIERS];
  if (
    typeof soldiers === 'object' &&
    soldiers !== null &&
    typeof writtenSoldiers === 'object' &&
    writtenSoldiers !== null
  ) {
    const both: Record<string, unknown> = { ...soldiers, ...writtenSoldiers };
    if (both.max === NO_CAP) delete both.max;
    next[SOLDIERS] = both;
  }
  for (const [key, value] of Object.entries(written))
    if ((isPlanFlag(row, key) && value === false) || (key === LABEL && value === '')) delete next[key];
  return next;
}

/** The problems of keys a row op does not write: a condition's id, which the server assigns, and the
 *  kind, which a row keeps. */
function fixedKeyProblems(
  written: Readonly<Record<string, unknown>>,
  path: JsonPath,
  adds: boolean,
): Problem[] {
  const problems: Problem[] = [];
  if (ID in written)
    problems.push(
      problem(
        [...path, ID],
        'serverAssigned',
        "A condition's id is the server's to assign, the lowest free slot; the result prints it.",
      ),
    );
  if (!adds && KIND in written)
    problems.push(
      problem(
        [...path, KIND],
        'invalidValue',
        'A row keeps its kind; remove it and add a row of the other kind.',
      ),
    );
  return problems;
}

/** Another condition of `plan` with `label`, which the editor refuses. */
function labelProblem(plan: ComputerSeat, row: PlanCondition, index: number, path: JsonPath): Problem | null {
  if (row.label === undefined) return null;
  const other = plan.conditions.findIndex((each, at) => at !== index && each.label === row.label);
  if (other < 0) return null;
  return problem([...path, LABEL], 'labelTaken', `conditions[${other}] is named "${row.label}" already.`);
}

/** The seat whose plan a row op writes, its draft, and why it is refused. */
function opened(
  op: OpOf<RowOpName>,
  id: string,
  batch: Batch,
): { readonly seat: Seat; readonly held: SeatDraft } | { readonly problems: Problem[] } {
  const seat = seatOf(id);
  const refused = notOfferedProblem(batch, seat, ['ops', op.index, 'id']);
  return refused === null ? { seat, held: seatDraft(batch, seat) } : { problems: [refused] };
}

const scopeOf = (seat: Seat, plan: ComputerSeat, batch: Batch): RefScope => ({
  seat,
  refs: new Set(plan.conditions.map(conditionRef)),
  batch,
});

const refused = (problems: readonly Problem[]): Validation => ({ ok: false, problems });

function signalProblem(batch: Batch, written: unknown, path: JsonPath): Problem {
  const message = `got ${sent(written)}. A signal condition waits for a signal of the scope, or one a create of this batch gives by its $name, and takes the signal's slot. Signals: ${signalsText(batch)}.`;
  return problem(path, 'unknownId', message);
}

/** Why `signal` cannot be what condition `index` of `plan` waits for: another condition holds the
 *  signal's slot, by waiting for it or by an id of its number. */
function signalSlotProblem(
  plan: ComputerSeat,
  signal: SignalId,
  index: number,
  path: JsonPath,
): Problem | null {
  const slot = idNumber(signal);
  const holder = plan.conditions.findIndex((row, at) => at !== index && conditionSlot(row) === slot);
  const row = plan.conditions[holder];
  if (row === undefined) return null;
  const message = `signal ${signal} has slot ${slot}, which conditions[${holder}] (${conditionRef(row)}) holds; a signal condition takes its signal's slot. Add it waiting for a signal whose slot is free, then set_condition its signal: that moves the holder to a free id.`;
  return problem(path, 'slotTaken', message);
}

/** Moves every $name of `seat`'s conditions whose ref the plan's change from `before` to `after`
 *  renamed. */
function followRenames(batch: Batch, seat: Seat, before: ComputerSeat, after: ComputerSeat): void {
  const renamed = new Map<ConditionRef, ConditionRef>();
  for (const [at, row] of before.conditions.entries()) {
    const next = after.conditions[at];
    if (next !== undefined && conditionRef(next) !== conditionRef(row))
      renamed.set(conditionRef(row), conditionRef(next));
  }
  const names = conditionNames(batch);
  for (const [name, held] of names) {
    const ref = renamed.get(held.ref);
    if (held.seat === seat && ref !== undefined) names.set(name, { seat, ref });
  }
}

/** The `as` of an add_condition, or why it is refused. */
function nameProblem(as: string | undefined, index: number, batch: Batch): Problem | null {
  if (as === undefined) return null;
  const at = ['ops', index, 'as'];
  if (!BATCH_NAME.test(as))
    return problem(
      at,
      'badName',
      `got "${as}". A name is "$" and a letter, then letters, digits or "_": "$t20".`,
    );
  if (conditionNames(batch).has(as) || batch.batchNames.has(as))
    return problem(at, 'duplicateName', `got "${as}", which an earlier op of the batch gives.`);
  return null;
}

const add_condition: OpHandler<'add_condition'> = {
  validate(op, id, batch) {
    const start = opened(op, id, batch);
    if ('problems' in start) return refused(start.problems);
    const { seat, held } = start;
    const { plan } = held;
    const path = valuePath(op.index);
    const problems = fixedKeyProblems(op.value, path, true);
    const named = nameProblem(op.as, op.index, batch);
    if (named !== null) problems.push(named);
    const kind = CONDITION_KINDS.find((each) => each === op.value[KIND]);
    if (kind === undefined)
      problems.push(
        problem(
          [...path, KIND],
          'unknownKind',
          `got ${sent(op.value[KIND])}. A condition is of kind ${CONDITION_KINDS.join(', ')}.`,
        ),
      );
    if (problems.length > 0 || kind === undefined) return refused(problems);
    const signal = batchSignal(batch, op.value[SIGNAL]);
    if (kind === 'signalRaised') {
      const wrong =
        signal === null
          ? signalProblem(batch, op.value[SIGNAL], [...path, SIGNAL])
          : signalSlotProblem(plan, signal, plan.conditions.length, [...path, SIGNAL]);
      if (wrong !== null) return refused([wrong]);
    }
    const change = addCondition(plan, kind as ConditionKind, defaultsOf(batch, seat, signal));
    if (!('plan' in change)) return refused([refusalProblem(change, path)]);
    const blank = change.plan.conditions.at(-1);
    if (blank === undefined) throw new Error('apply_edits: addCondition added no row');
    const resolved = resolveRow(op.value, path, scopeOf(seat, plan, batch));
    if (resolved.problems.length > 0) return refused(resolved.problems);
    const parsed = parseCondition(merged(blank, resolved.row), path);
    if (!parsed.ok) return refused(parsed.problems);
    const index = plan.conditions.length;
    const next = { ...plan, conditions: [...plan.conditions, parsed.row] };
    const found = [labelProblem(next, parsed.row, index, path), ...rowProblems(parsed.row, path, batch)];
    const all = found.filter((each): each is Problem => each !== null);
    if (all.length > 0) return refused(all);
    if (op.as !== undefined) conditionNames(batch).set(op.as, { seat, ref: conditionRef(parsed.row) });
    return planWrite(batch, held, next, 'conditionAdd', 'patched', index);
  },
};

const add_task: OpHandler<'add_task'> = {
  validate(op, id, batch) {
    const start = opened(op, id, batch);
    if ('problems' in start) return refused(start.problems);
    const { seat, held } = start;
    const { plan } = held;
    const path = valuePath(op.index);
    const kind = TASK_KINDS.find((each) => each === op.value[KIND]);
    if (kind === undefined)
      return refused([
        problem(
          [...path, KIND],
          'unknownKind',
          `got ${sent(op.value[KIND])}. A task is of kind ${TASK_KINDS.join(', ')}.`,
        ),
      ]);
    const change = addTask(plan, kind as TaskKind, defaultsOf(batch, seat, null));
    if (!('plan' in change)) return refused([refusalProblem(change, path)]);
    const blank = change.plan.tasks.at(-1);
    if (blank === undefined) throw new Error('apply_edits: addTask added no row');
    const resolved = resolveRow(op.value, path, scopeOf(seat, plan, batch));
    if (resolved.problems.length > 0) return refused(resolved.problems);
    const parsed = parseTask(merged(blank, resolved.row), path);
    if (!parsed.ok) return refused(parsed.problems);
    const found = rowProblems(parsed.row, path, batch);
    if (found.length > 0) return refused(found);
    const index = plan.tasks.length;
    const next = { ...plan, tasks: [...plan.tasks, parsed.row] };
    const notes = takesSeatTribe(op.value) ? [seatTribeNote(index, seat, seatTribe(batch, seat))] : [];
    return withNotes(planWrite(batch, held, next, 'taskAdd', 'patched', index), notes);
  },
};

/** The row at the op's index, or why the index or `expect` does not fit it. */
function rowAt<Row extends PlanCondition | PlanTask>(
  rows: readonly Row[],
  list: List,
  op: OpOf<'set_condition' | 'set_task' | 'remove_condition' | 'remove_task'>,
): { readonly row: Row } | { readonly problem: Problem } {
  if (typeof op.expect[KIND] !== 'string') {
    const message = `got ${sent(op.expect[KIND])}. expect names the row's kind: {"kind": ..., and any fields to check}.`;
    return { problem: problem(['ops', op.index, 'expect', KIND], 'missingField', message) };
  }
  const row = rows[op.line];
  if (row === undefined) {
    const held =
      rows.length === 0 ? `The plan has no ${list}.` : `The plan has ${list} 0 to ${rows.length - 1}.`;
    return { problem: problem(['ops', op.index, 'index'], 'noLine', `got ${op.line}. ${held}`) };
  }
  const differs = Object.entries(op.expect).find(
    ([key, value]) => JSON.stringify(Reflect.get(row, key)) !== JSON.stringify(value),
  );
  if (differs === undefined) return { row };
  const message = `${list}[${op.line}] has ${differs[0]} ${sent(Reflect.get(row, differs[0]))}, not ${sent(differs[1])}. It is ${JSON.stringify(row)}.`;
  return { problem: problem(['ops', op.index, 'expect', differs[0]], 'lineMismatch', message) };
}

const setPath = (index: number): JsonPath => ['ops', index, 'set'];

const set_condition: OpHandler<'set_condition'> = {
  validate(op, id, batch) {
    const start = opened(op, id, batch);
    if ('problems' in start) return refused(start.problems);
    const { seat, held } = start;
    const at = rowAt(held.plan.conditions, 'conditions', op);
    if ('problem' in at) return refused([at.problem]);
    const path = setPath(op.index);
    const fixed = fixedKeyProblems(op.set, path, false);
    if (fixed.length > 0) return refused(fixed);
    let { plan } = held;
    const { [SIGNAL]: signal, ...rest } = op.set;
    if (signal !== undefined && at.row.kind === 'signalRaised') {
      const stored = batchSignal(batch, signal);
      const waiting = plan.conditions.findIndex(
        (row, i) => i !== op.line && row.kind === 'signalRaised' && row.signal === stored,
      );
      if (stored === null) return refused([signalProblem(batch, signal, [...path, SIGNAL])]);
      if (waiting >= 0) {
        const message = `conditions[${waiting}] waits for ${stored} already; one condition of a plan waits for a signal.`;
        return refused([problem([...path, SIGNAL], 'slotTaken', message)]);
      }
      const moved = setSignal(plan, op.line, stored);
      if (!('plan' in moved)) return refused([refusalProblem(moved, path)]);
      followRenames(batch, seat, plan, moved.plan);
      plan = moved.plan;
    }
    const row = plan.conditions[op.line];
    if (row === undefined) throw new Error('apply_edits: setSignal lost the row');
    const written = row.kind === 'signalRaised' ? rest : op.set;
    const resolved = resolveRow(written, path, scopeOf(seat, plan, batch));
    if (resolved.problems.length > 0) return refused(resolved.problems);
    const parsed = parseCondition(merged(row, resolved.row), path);
    if (!parsed.ok) return refused(parsed.problems);
    const next = {
      ...plan,
      conditions: plan.conditions.map((each, i) => (i === op.line ? parsed.row : each)),
    };
    const found = [labelProblem(next, parsed.row, op.line, path), ...rowProblems(parsed.row, path, batch)];
    const all = found.filter((each): each is Problem => each !== null);
    if (all.length > 0) return refused(all);
    return planWrite(batch, held, next, 'condition', 'patched', op.line);
  },
};

const set_task: OpHandler<'set_task'> = {
  validate(op, id, batch) {
    const start = opened(op, id, batch);
    if ('problems' in start) return refused(start.problems);
    const { seat, held } = start;
    const { plan } = held;
    const at = rowAt(plan.tasks, 'tasks', op);
    if ('problem' in at) return refused([at.problem]);
    const path = setPath(op.index);
    const fixed = fixedKeyProblems(op.set, path, false);
    if (fixed.length > 0) return refused(fixed);
    const resolved = resolveRow(op.set, path, scopeOf(seat, plan, batch));
    if (resolved.problems.length > 0) return refused(resolved.problems);
    const parsed = parseTask(merged(at.row, resolved.row), path);
    if (!parsed.ok) return refused(parsed.problems);
    const found = rowProblems(parsed.row, path, batch);
    if (found.length > 0) return refused(found);
    const next = { ...plan, tasks: plan.tasks.map((each, i) => (i === op.line ? parsed.row : each)) };
    return planWrite(batch, held, next, 'task', 'patched', op.line);
  },
};

/** `[0] defend, [2] attack`: rows of a list by index and kind. */
const rowsText = (rows: readonly (PlanCondition | PlanTask)[], indices: readonly number[]): string =>
  indices.map((index) => `[${index}] ${rows[index]?.kind ?? ''}`).join(', ');

const remove_condition: OpHandler<'remove_condition'> = {
  validate(op, id, batch) {
    const start = opened(op, id, batch);
    if ('problems' in start) return refused(start.problems);
    const { seat, held } = start;
    const { plan } = held;
    const at = rowAt(plan.conditions, 'conditions', op);
    if ('problem' in at) return refused([at.problem]);
    const ref = conditionRef(at.row);
    const users = refUsers(plan, ref);
    const conditions = users.conditions.filter((index) => index !== op.line);
    if (users.tasks.length + conditions.length > 0) {
      const named = [
        ...(users.tasks.length > 0 ? [`tasks ${rowsText(plan.tasks, users.tasks)}`] : []),
        ...(conditions.length > 0 ? [`conditions ${rowsText(plan.conditions, conditions)}`] : []),
      ].join(' and ');
      const message = `${ref} is named by ${named}. Point them at another condition with set_task or set_condition, or remove them, earlier in the batch.`;
      return refused([problem(['ops', op.index, 'index'], 'inUse', message)]);
    }
    const names = conditionNames(batch);
    for (const [name, named] of names) if (named.seat === seat && named.ref === ref) names.delete(name);
    return planWrite(batch, held, removeCondition(plan, op.line), 'conditionRemove', 'patched', op.line);
  },
};

const remove_task: OpHandler<'remove_task'> = {
  validate(op, id, batch) {
    const start = opened(op, id, batch);
    if ('problems' in start) return refused(start.problems);
    const { held } = start;
    const at = rowAt(held.plan.tasks, 'tasks', op);
    if ('problem' in at) return refused([at.problem]);
    return planWrite(batch, held, removeTask(held.plan, op.line), 'taskRemove', 'patched', op.line);
  },
};

export const ROW_OPS = { add_condition, add_task, set_condition, set_task, remove_condition, remove_task };
