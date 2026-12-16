import { INT32_MAX, INT32_MIN, Int32 } from '@open-northland/data';
import {
  type AnyCounter,
  addCounter,
  addSharedCounter,
  isSharedCounter,
  namingRules,
  scriptIndex,
  setCounterStart,
  setCounterValues,
} from '@open-northland/editor/rules';
import { type CounterRef, type CounterValueName, Label, MAX_LIST_ENTRIES } from '@open-northland/map-format';
import { z } from 'zod';
import { counterText } from '../reads/thing-rows.js';
import { qualifiedId } from '../session/index.js';
import type { Batch } from './batch.js';
import type { OpHandler, Validation } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  recordThing,
  roomProblem,
  thingHandler,
  valuePath,
} from './things.js';
import type { User } from './users.js';

const TYPE = 'counter';
/** The room a new shared counter takes. */
const SHARED_TYPE = 'sharedCounter';
const START = 'start';
const VALUES = 'values';
const SHARED = 'shared';
const KEYS = [LABEL, START, VALUES];
const VALUES_TEXT = `the values that have a name, each value and each name once: [{"value": 1, "label": "sword"}]; [] for none`;
const MAIN_ONLY =
  'The main script lists the shared counters; write them in a call on scope main. A sub-map only names them.';
const START_TEXT = `a whole number ${INT32_MIN}..${INT32_MAX}`;

const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

/** The start `value` gives, checked; undefined where it gives none. */
function startOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
): { readonly start: number | undefined; readonly problems: readonly Problem[] } {
  const start = value[START];
  if (start === undefined) return { start: undefined, problems: [] };
  const parsed = Int32.safeParse(start);
  if (parsed.success) return { start: parsed.data, problems: [] };
  const message = `got ${sent(start)}. ${START} takes ${START_TEXT}.`;
  return { start: undefined, problems: [problem([...path, START], 'invalidValue', message)] };
}

const unique = (list: readonly unknown[]): boolean => new Set(list).size === list.length;
const Values = z
  .array(z.strictObject({ value: Int32, label: Label }))
  .max(MAX_LIST_ENTRIES)
  .refine((rows) => unique(rows.map((row) => row.value)) && unique(rows.map((row) => row.label)));

/** The named values `value` gives, checked; undefined where it gives none. */
function valuesOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
): { readonly values: readonly CounterValueName[] | undefined; readonly problems: readonly Problem[] } {
  const written = value[VALUES];
  if (written === undefined) return { values: undefined, problems: [] };
  const parsed = Values.safeParse(written);
  if (parsed.success) return { values: parsed.data, problems: [] };
  const message = `got ${sent(written)}. ${VALUES} takes ${VALUES_TEXT}.`;
  return { values: undefined, problems: [problem([...path, VALUES], 'invalidValue', message)] };
}

/** Whether `value` makes a counter every map shares, which only the main script's calls may. */
function sharedOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
): { readonly shared: boolean; readonly problems: readonly Problem[] } {
  const shared = value[SHARED] ?? false;
  if (typeof shared !== 'boolean') {
    const message = `got ${sent(shared)}. ${SHARED} takes true for a counter the main map and its sub-maps share.`;
    return { shared: false, problems: [problem([...path, SHARED], 'invalidValue', message)] };
  }
  if (!shared || batch.scope === null) return { shared, problems: [] };
  return { shared, problems: [problem([...path, SHARED], 'invalidValue', `got true. ${MAIN_ONLY}`)] };
}

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const value = op.value ?? {};
    const problems = keyProblems(value, [...KEYS, SHARED], { key: 'id', noun: TYPE }, path);
    const label = labelOf(value, path, false);
    if (!label.ok) problems.push(...label.problems);
    const start = startOf(value, path);
    const values = valuesOf(value, path);
    const { shared, problems: refusals } = sharedOf(value, path, batch);
    problems.push(...start.problems, ...values.problems, ...refusals);
    const room = roomProblem(batch, shared ? SHARED_TYPE : TYPE, op.index);
    if (room !== null) problems.push(room);
    if (problems.length > 0 || !label.ok) return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        // A create without a start starts where the editor's new counter does.
        const edit = (shared ? addSharedCounter : addCounter)(draft.script, undefined, start.start);
        if (edit.id !== id) throw new Error(`apply_edits: counter ${id} came out as ${edit.id}`);
        draft.script = setCounterValues(edit.script, edit.id, values.values ?? []).script;
        recordThing(draft, edit.parts, { type: TYPE, id, change: 'created' });
      },
    };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const problems = keyProblems(op.value, KEYS, { key: 'id', noun: TYPE }, path, (key) =>
      key === SHARED ? "A counter stays shared or one map's own; create another and name it instead. " : '',
    );
    const label = labelOf(op.value, path, true);
    if (!label.ok) problems.push(...label.problems);
    const start = startOf(op.value, path);
    const values = valuesOf(op.value, path);
    problems.push(...start.problems, ...values.problems);
    const own = start.start !== undefined || values.values !== undefined;
    if (label.ok && !label.write.written && !own && problems.length === 0)
      problems.push(problem(path, 'missingField', `A patch of a ${TYPE} writes ${KEYS.join(', ')}.`));
    if (problems.length > 0 || !label.ok) return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        if (!own) {
          // The label step writes the label and reports it changed.
          recordThing(draft, [], { type: TYPE, id, change: 'unchanged' });
          return;
        }
        // A thing of the counter type has a counter id.
        const counter = id as CounterRef;
        const before = draft.script;
        if (start.start !== undefined)
          draft.script = setCounterStart(draft.script, counter, start.start).script;
        if (values.values !== undefined)
          draft.script = setCounterValues(draft.script, counter, values.values).script;
        recordThing(draft, draft.script === before ? [] : ['rules'], { type: TYPE, id, change: 'patched' });
      },
    };
  },
};

/** The rules of the sub-maps that name shared counter `id`, whose script a call on the main map leaves. */
function subMapUsers(id: string, batch: Batch): User[] {
  if (!isSharedCounter(id)) return [];
  return [...batch.map.subMaps.values()].flatMap((scope) =>
    [...namingRules(scriptIndex(scope), id)].map((rule) => ({
      text: qualifiedId(batch.map, scope.subMap, rule),
      line: false,
    })),
  );
}

/** What a counter holds beside its id, as a create or a patch writes it. */
const held = ({ id: _, ...counter }: AnyCounter) => counter;
const PREFIX = { own: 'ct', shared: 'sc' } as const;

/** Counters, a map's own and the shared ones of the main script: made past the largest id, given a start,
 *  named values and a label, deleted. */
export const COUNTER_HANDLER = thingHandler({
  type: TYPE,
  target: TYPE,
  ids: {
    newId(op, { script }) {
      const shared = op.op === 'create' && op.value?.[SHARED] === true;
      const rows = (shared ? script.sharedCounters : script.counters) ?? [];
      return { prefix: shared ? PREFIX.shared : PREFIX.own, taken: () => rows.map((row) => row.id) };
    },
  },
  missing: (id, documents) =>
    isSharedCounter(id) && !documents.main
      ? { code: 'mainScopeOnly', message: `got "${id}". ${MAIN_ONLY}` }
      : undefined,
  view: (row) => held(row as AnyCounter),
  describe: (row) => counterText(row as AnyCounter),
  create,
  patch,
  users: subMapUsers,
});
