import { INT32_MAX, INT32_MIN } from '@open-northland/data';
import { addCounter, setCounterStart } from '@open-northland/editor/rules';
import type { CounterId, ScriptDocument } from '@open-northland/map-format';
import type { OpHandler, Validation } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  labelText,
  recordThing,
  roomProblem,
  thingHandler,
  valuePath,
} from './things.js';

const TYPE = 'counter';
const START = 'start';
/** Where a counter the agent makes without a start starts, as one the editor's slot makes. */
const DEFAULT_START = 0;
const START_TEXT = `a whole number ${INT32_MIN}..${INT32_MAX}`;
type Counter = NonNullable<ScriptDocument['counters']>[number];

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

/** The start `value` gives, checked; undefined where it gives none. */
function startOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
): { readonly start: number | undefined; readonly problems: readonly Problem[] } {
  const start = value[START];
  if (start === undefined) return { start: undefined, problems: [] };
  if (typeof start === 'number' && Number.isInteger(start) && start >= INT32_MIN && start <= INT32_MAX)
    return { start, problems: [] };
  const message = `got ${sent(start)}. ${START} takes ${START_TEXT}.`;
  return { start: undefined, problems: [problem([...path, START], 'invalidValue', message)] };
}

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const value = op.value ?? {};
    const problems = keyProblems(value, [LABEL, START], { key: 'id', noun: TYPE }, path);
    const label = labelOf(value, path, false);
    if (!label.ok) problems.push(...label.problems);
    const start = startOf(value, path);
    problems.push(...start.problems);
    const room = roomProblem(batch, TYPE, op.index);
    if (room !== null) problems.push(room);
    if (problems.length > 0 || !label.ok) return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        const edit = addCounter(draft.script, undefined, start.start ?? DEFAULT_START);
        if (edit.id !== id) throw new Error(`apply_edits: counter ${id} came out as ${edit.id}`);
        draft.script = edit.script;
        recordThing(draft, edit.parts, { type: TYPE, id, change: 'created' });
      },
    };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const problems = keyProblems(op.value, [LABEL, START], { key: 'id', noun: TYPE }, path);
    const label = labelOf(op.value, path, true);
    if (!label.ok) problems.push(...label.problems);
    const start = startOf(op.value, path);
    problems.push(...start.problems);
    if (label.ok && !label.write.written && start.start === undefined && problems.length === 0)
      problems.push(
        problem(path, 'missingField', `A patch of a ${TYPE} writes its label, its start or both.`),
      );
    if (problems.length > 0 || !label.ok) return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        if (start.start === undefined) {
          // The label step writes the label and reports it changed.
          recordThing(draft, [], { type: TYPE, id, change: 'unchanged' });
          return;
        }
        // A thing of the counter type has a counter id.
        const edit = setCounterStart(draft.script, id as CounterId, start.start);
        draft.script = edit.script;
        recordThing(draft, edit.parts, { type: TYPE, id, change: 'patched' });
      },
    };
  },
};

/** Counters: made past the largest id, given a start and a label, deleted. */
export const COUNTER_HANDLER = thingHandler({
  type: TYPE,
  target: TYPE,
  ids: { prefix: 'ct' },
  view: (row) => {
    const counter = row as Counter;
    return { ...(counter.label === undefined ? {} : { label: counter.label }), start: counter.start };
  },
  describe: (row) => `counter starting at ${(row as Counter).start}${labelText(row.label)}`,
  create,
  patch,
});
