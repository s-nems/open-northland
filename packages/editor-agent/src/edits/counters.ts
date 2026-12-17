import { INT32_MAX, INT32_MIN, Int32, OPTION_CHOICES } from '@open-northland/data';
import {
  type AnyCounter,
  addCounter,
  addSharedCounter,
  isSharedCounter,
  namingRules,
  scriptIndex,
  setCounterOption,
  setCounterStart,
  setCounterValues,
} from '@open-northland/editor/rules';
import {
  type CounterOption,
  type CounterRef,
  type CounterValueName,
  Label,
  MAX_LIST_ENTRIES,
  type TextId,
} from '@open-northland/map-format';
import { z } from 'zod';
import { counterText } from '../reads/thing-rows.js';
import { qualifiedId } from '../session/index.js';
import type { Batch } from './batch.js';
import type { OpHandler, Validation } from './handler.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import {
  claimLabel,
  isPerSeat,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  PER_SEAT,
  perSeatOf,
  recordThing,
  roomProblem,
  rowOf,
  thingHandler,
  valuePath,
  writePerSeat,
} from './things.js';
import type { User } from './users.js';

const TYPE = 'counter';
/** The room a new shared counter takes. */
const SHARED_TYPE = 'sharedCounter';
const START = 'start';
const VALUES = 'values';
const SHARED = 'shared';
const OPTION = 'option';
const KEYS = [LABEL, START, VALUES, OPTION, PER_SEAT];
const PER_SEAT_SHARED = 'A shared counter is one counter of the whole map and takes no perSeat.';
const PER_SEAT_OPTION =
  "A counter each seat has one of gives no option: every seat's starts at start. Take the option off with null, or make the counter one for all with perSeat false.";
const VALUES_TEXT = `the values that have a name, each value and each name once: [{"value": 1, "label": "sword"}]; [] for none`;
const OPTION_TEXT = `what the player picks the start by in the game's menu, text ids titling it: {"title": "t1", "choices": [{"value": 0, "title": "t2"}, {"value": 1, "title": "t3"}]}, ${OPTION_CHOICES.min} to ${OPTION_CHOICES.max} choices, each value once; null for none`;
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

const OptionValue = z
  .strictObject({
    title: z.string(),
    choices: z
      .array(z.strictObject({ value: Int32, title: z.string() }))
      .min(OPTION_CHOICES.min)
      .max(OPTION_CHOICES.max)
      .refine((rows) => unique(rows.map((row) => row.value))),
  })
  .nullable();

/** The option `value` gives, its texts resolved; undefined where it gives none, null for one it drops. */
function optionOf(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
): { readonly option: CounterOption | null | undefined; readonly problems: readonly Problem[] } {
  const written = value[OPTION];
  if (written === undefined) return { option: undefined, problems: [] };
  const at = [...path, OPTION];
  const refuse = (message: string) => ({
    option: undefined,
    problems: [problem(at, 'invalidValue', message)],
  });
  const parsed = OptionValue.safeParse(written);
  if (!parsed.success) return refuse(`got ${sent(written)}. ${OPTION} takes ${OPTION_TEXT}.`);
  if (parsed.data === null) return { option: null, problems: [] };
  if (batch.scope !== null) return refuse('Only the main script gives the player an option.');
  const problems: Problem[] = [];
  const text = (reference: string, field: JsonPath): TextId => {
    const named = batch.resolve(reference, 'text', field);
    const gone = named.ok ? batch.missing(named.id, 'text', field) : named.problem;
    if (gone !== null) problems.push(gone);
    return (named.ok ? named.id : reference) as TextId;
  };
  const option = {
    title: text(parsed.data.title, [...at, 'title']),
    choices: parsed.data.choices.map((choice, index) => ({
      value: choice.value,
      title: text(choice.title, [...at, 'choices', index, 'title']),
    })),
  };
  return { option, problems };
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
    const option = optionOf(value, path, batch);
    const perSeat = perSeatOf(value, path);
    problems.push(...start.problems, ...values.problems, ...option.problems, ...refusals);
    if (!perSeat.ok) problems.push(perSeat.problem);
    else if (perSeat.perSeat === true && shared)
      problems.push(problem([...path, PER_SEAT], 'invalidValue', `got true. ${PER_SEAT_SHARED}`));
    else if (perSeat.perSeat === true && option.option !== undefined && option.option !== null)
      problems.push(problem([...path, PER_SEAT], 'invalidValue', `got true. ${PER_SEAT_OPTION}`));
    const room = roomProblem(batch, shared ? SHARED_TYPE : TYPE, op.index);
    if (room !== null) problems.push(room);
    if (problems.length > 0 || !label.ok || !perSeat.ok) return refused(...problems);
    claimLabel(batch, { type: TYPE, kin: kinOf(TYPE) }, id, label.write, op.index);
    return {
      ok: true,
      apply(draft) {
        // A create without a start starts where the editor's new counter does.
        const edit = (shared ? addSharedCounter : addCounter)(draft.script, undefined, start.start);
        if (edit.id !== id) throw new Error(`apply_edits: counter ${id} came out as ${edit.id}`);
        const named = setCounterValues(edit.script, edit.id, values.values ?? []).script;
        draft.script = setCounterOption(named, edit.id, option.option ?? null).script;
        writePerSeat(draft, id, perSeat.perSeat);
        recordThing(draft, edit.parts, { type: TYPE, id, change: 'created' });
      },
    };
  },
};

/** Why a patch leaves counter `id` with both an option and perSeat, which no counter holds: refused at
 *  the key the patch writes, perSeat where it writes both. */
function optionBesidePerSeat(
  id: string,
  option: CounterOption | null | undefined,
  perSeat: boolean | undefined,
  path: JsonPath,
  batch: Batch,
): Problem | null {
  const stored = rowOf(batch.documents.script, TYPE, id);
  const optioned =
    option === undefined
      ? stored !== undefined && 'option' in stored && stored.option !== undefined
      : option !== null;
  if (!optioned || !(perSeat ?? isPerSeat(stored))) return null;
  const key = perSeat === true ? PER_SEAT : OPTION;
  return problem([...path, key], 'invalidValue', PER_SEAT_OPTION);
}

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const shared = isSharedCounter(id);
    const keys = shared ? KEYS.filter((key) => key !== PER_SEAT) : KEYS;
    const problems = keyProblems(op.value, keys, { key: 'id', noun: TYPE }, path, (key) =>
      key === SHARED
        ? "A counter stays shared or one map's own; create another and name it instead. "
        : key === PER_SEAT
          ? `${PER_SEAT_SHARED} `
          : '',
    );
    const label = labelOf(op.value, path, true);
    if (!label.ok) problems.push(...label.problems);
    const start = startOf(op.value, path);
    const values = valuesOf(op.value, path);
    const option = optionOf(op.value, path, batch);
    const perSeat = shared ? { ok: true as const, perSeat: undefined } : perSeatOf(op.value, path);
    problems.push(...start.problems, ...values.problems, ...option.problems);
    if (!perSeat.ok) problems.push(perSeat.problem);
    else if (option.problems.length === 0) {
      const both = optionBesidePerSeat(id, option.option, perSeat.perSeat, path, batch);
      if (both !== null) problems.push(both);
    }
    const own =
      start.start !== undefined ||
      values.values !== undefined ||
      option.option !== undefined ||
      (perSeat.ok && perSeat.perSeat !== undefined);
    if (label.ok && !label.write.written && !own && problems.length === 0)
      problems.push(problem(path, 'missingField', `A patch of a ${TYPE} writes ${keys.join(', ')}.`));
    if (problems.length > 0 || !label.ok || !perSeat.ok) return refused(...problems);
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
        // The option a counter for all may give goes on after perSeat comes off, and off before it comes on.
        if (perSeat.perSeat === false) writePerSeat(draft, id, false);
        if (option.option !== undefined)
          draft.script = setCounterOption(draft.script, counter, option.option).script;
        if (perSeat.perSeat === true) writePerSeat(draft, id, true);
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
