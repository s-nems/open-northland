import type { SubMapId } from '@open-northland/data';
import {
  type ComputerSeat,
  type Counter,
  type CounterId,
  type CounterRef,
  type CounterValueName,
  computerReferences,
  GOAL_FIELDS,
  MAX_LIST_ENTRIES,
  RESULT_FIELDS,
  type Rule,
  type ScriptDocument,
  type SharedCounter,
  SharedCounterId,
} from '@open-northland/map-format';
import { freeId, type MapContent, type MapScopeModel, type ModelPart, scopeOf } from '../../model/index.js';
import { clearCounter, deleteFromScript, replacedAt, withoutCounter } from './delete.js';
import { type RuleStep, ruleStep, type ScriptEdit, type ScriptEdits } from './edit.js';
import { type Referent, replaceReferents } from './references.js';
import { rewritten, ruleEdit } from './rules.js';
import {
  appended,
  type LabelRefusal,
  labelTaken,
  type NewThing,
  named,
  type ThingRefusal,
} from './things.js';

/** A counter a rule may name: one of its own script's, or one the main script shares with every map. */
export type AnyCounter = Counter | SharedCounter;

const OWN_PREFIX = 'ct';
const SHARED_PREFIX = 'sc';
/** Where a new counter starts: at nothing counted. Editor design value. */
export const NEW_COUNTER_START = 0;
const NONE: readonly never[] = [];

export const isSharedCounter = (id: unknown): id is SharedCounterId => SharedCounterId.safeParse(id).success;

/** The counters `script` lists, its own and the ones it shares. */
export const listedCounters = (script: ScriptDocument): readonly AnyCounter[] => [
  ...(script.counters ?? NONE),
  ...(script.sharedCounters ?? NONE),
];

/** The counters the rules of `script` may name: its own, then those of the main script `main` every map
 *  shares. */
export const countersInReach = (script: ScriptDocument, main: ScriptDocument): readonly AnyCounter[] => [
  ...(script.counters ?? NONE),
  ...(main.sharedCounters ?? NONE),
];

/** Every map of `map`, the main one first. */
const scopesOf = (map: MapContent): readonly MapScopeModel[] => [map.main, ...map.subMaps.values()];

/** The counters a shared one stands beside in some map, whose names it therefore takes none of. */
export const countersOfEveryMap = (map: MapContent): readonly AnyCounter[] => [
  ...(map.main.script.sharedCounters ?? NONE),
  ...scopesOf(map).flatMap(({ script }): readonly Counter[] => script.counters ?? NONE),
];

/** The script with a new counter named `label` starting at `start`, under the next free id. */
export function addCounter(
  script: ScriptDocument,
  label: string | undefined,
  start = NEW_COUNTER_START,
): NewThing<CounterId> {
  return put(script, named({ start }, label), 'newCounter');
}

/** The main script with a new shared counter named `label` starting at `start`. */
export function addSharedCounter(
  main: ScriptDocument,
  label: string | undefined,
  start = NEW_COUNTER_START,
): NewThing<SharedCounterId> {
  return putShared(main, named({ start }, label), 'newCounter');
}

/** What a counter holds beside its id, which {@link shareCounter} and {@link unshareCounter} carry over. */
type Held = Omit<AnyCounter, 'id'>;

function put(script: ScriptDocument, held: Held, step: RuleStep): NewThing<CounterId> {
  const counters = script.counters ?? [];
  const id = freeId(OWN_PREFIX, idsOf(counters)) as CounterId | null;
  const write = (rows: Counter[]) => ({ ...script, counters: rows });
  return appended(script, counters, MAX_LIST_ENTRIES, id, (free) => ({ id: free, ...held }), write, step);
}

function putShared(main: ScriptDocument, held: Held, step: RuleStep): NewThing<SharedCounterId> {
  const counters = main.sharedCounters ?? [];
  const id = freeId(SHARED_PREFIX, idsOf(counters)) as SharedCounterId | null;
  const write = (rows: SharedCounter[]) => ({ ...main, sharedCounters: rows });
  return appended(main, counters, MAX_LIST_ENTRIES, id, (free) => ({ id: free, ...held }), write, step);
}

const idsOf = (rows: readonly { readonly id: string }[]): string[] => rows.map((row) => row.id);

/** `rows` with counter `id` as `change` leaves it; the same rows when it leaves it as it was. */
function changed<Row extends AnyCounter>(rows: Row[], id: CounterRef, change: (row: Row) => Row): Row[] {
  if (!rows.some((row) => row.id === id)) throw new Error(`rules: the script has no counter ${id}`);
  return rewritten(rows, (row) => (row.id === id ? change(row) : row));
}

/** The script with its counter `id`, own or shared, as `change` leaves it. */
export function withCounter(
  script: ScriptDocument,
  id: CounterRef,
  change: <Row extends AnyCounter>(row: Row) => Row,
  step: RuleStep,
): ScriptEdit {
  const list = isSharedCounter(id) ? 'sharedCounters' : 'counters';
  const before: AnyCounter[] = script[list] ?? [];
  const rows = changed(before, id, change);
  return ruleEdit(script, rows === before ? script : { ...script, [list]: rows }, ruleStep(step));
}

/** The script that lists counter `id` with it starting at `start`. */
export const setCounterStart = (script: ScriptDocument, id: CounterRef, start: number): ScriptEdit =>
  withCounter(script, id, (row) => (row.start === start ? row : { ...row, start }), 'counterStart');

/** The script that lists counter `id` with `values` as its named values, each value once, in the order
 *  given; none leaves the counter without. */
export function setCounterValues(
  script: ScriptDocument,
  id: CounterRef,
  values: readonly CounterValueName[],
): ScriptEdit {
  const change = <Row extends AnyCounter>(row: Row): Row => {
    const held = row.values ?? NONE;
    if (held.length === values.length && held.every((each, at) => sameName(each, values[at]))) return row;
    const { values: _, ...plain } = row;
    // Only the optional names change, so the row stays of its own shape.
    return (values.length === 0 ? plain : { ...plain, values: [...values] }) as Row;
  };
  return withCounter(script, id, change, 'counterValues');
}

const sameName = (a: CounterValueName, b: CounterValueName | undefined): boolean =>
  a.value === b?.value && a.label === b.label;

/** One change of several maps' scripts, and the counter it made, or why it made none. */
export type CounterMove<Id> = ScriptEdits & {
  readonly id: Id | null;
  readonly refused: ThingRefusal | LabelRefusal | null;
};

/**
 * Counter `id` of the map `subMap` shared by every map: the main script lists it under a new id with its
 * name, start and named values, and every field of its own map that named it names the shared one. Refused
 * while a counter of some map has its name, since that map's rules would offer two of it.
 */
export function shareCounter(
  map: MapContent,
  subMap: SubMapId | null,
  id: CounterId,
): CounterMove<SharedCounterId> {
  const { script } = scopeOf(map, subMap);
  const held = script.counters?.find((counter) => counter.id === id);
  if (held === undefined) throw new Error(`rules: the script has no counter ${id}`);
  const step = ruleStep('shareCounter');
  const others = countersOfEveryMap(map).filter((counter) => counter !== held);
  if (held.label !== undefined && labelTaken(others, held.label))
    return { step, edits: [], id: null, refused: 'taken' };
  // A counter every map shares is one counter, whoever had one each before.
  const { id: _, perSeat: __, ...rest } = held;
  const made = putShared(map.main.script, rest, 'shareCounter');
  if (made.id === null) return { step, edits: [], id: null, refused: made.refused };
  const from = subMap === null ? made.script : script;
  const renamed = withCounterAs(from, id, made.id);
  const own = withoutCounter(renamed.script, id);
  const edits: ScriptEdit[] = [{ base: script, script: own, step, parts: renamed.parts }];
  if (subMap !== null) edits.push(made);
  return { step, edits, id: made.id, refused: null };
}

/**
 * Shared counter `id` shared no more: each map that names it, the map `subMap` whether it does or not, and
 * the main one where the player picks its start, gets a counter of its own with the same name, start and
 * named values, the main map's its option. `id` of the answer is the one of `subMap`. Refused whole when
 * one of those maps has no room for another counter.
 */
export function unshareCounter(
  map: MapContent,
  subMap: SubMapId | null,
  id: SharedCounterId,
): CounterMove<CounterId> {
  const held = map.main.script.sharedCounters?.find((counter) => counter.id === id);
  if (held === undefined) throw new Error(`rules: the map shares no counter ${id}`);
  const step = ruleStep('unshareCounter');
  const { id: _, ...rest } = held;
  // Only the main script gives the player an option.
  const { option: _option, ...plain } = rest;
  const shown = scopeOf(map, subMap).script;
  const edits: ScriptEdit[] = [];
  let own: CounterId | null = null;
  for (const { script } of scopesOf(map)) {
    let next = script;
    let parts: readonly ModelPart[] = ['rules'];
    const asked = script === map.main.script && held.option !== undefined;
    if (script === shown || asked || withCounterAs(script, id, null).script !== script) {
      const made = put(script, script === map.main.script ? rest : plain, 'unshareCounter');
      if (made.id === null) return { step, edits: [], id: null, refused: made.refused };
      if (script === shown) own = made.id;
      const renamed = withCounterAs(made.script, id, made.id);
      next = renamed.script;
      parts = renamed.parts;
    }
    if (script === map.main.script) next = withoutCounter(next, id);
    if (next !== script) edits.push({ base: script, script: next, step, parts });
  }
  return { step, edits, id: own, refused: null };
}

/** The map without counter `id` of `subMap`, or without shared counter `id`, whose fields every map
 *  empties as `deleteFromScript` empties a deleted thing's. */
export function deleteCounter(map: MapContent, subMap: SubMapId | null, id: CounterRef): ScriptEdits {
  const home = isSharedCounter(id) ? map.main.script : scopeOf(map, subMap).script;
  const others = isSharedCounter(id) ? scopesOf(map).map(({ script }) => script) : [];
  const cleared = others.filter((script) => script !== home).map((script) => clearCounter(script, id));
  const edits = [deleteFromScript(home, id), ...cleared.filter((one) => one.script !== one.base)];
  return { step: ruleStep('deleteCounter'), edits };
}

/** `script` with every field that names counter `from` naming `to`, null for none, and the parts of the
 *  model that changed with it; its lists of counters stay. */
function withCounterAs(
  script: ScriptDocument,
  from: CounterRef,
  to: CounterRef | null,
): Pick<ScriptEdit, 'script' | 'parts'> {
  const replace = (referent: Referent) => (referent === from ? to : undefined);
  const folders = rewritten(script.folders, (folder) => {
    const rules = rewritten(folder.rules, (rule) => ruleWith(rule, from, to, replace));
    return rules === folder.rules ? folder : { ...folder, rules };
  });
  const computer = rewritten(script.computer, (seat) => {
    let next: unknown = seat;
    for (const { names, value, path } of computerReferences(seat))
      if (names === 'counter' && value === from) next = replacedAt(next, path, to);
    // Only fields that held a counter's id hold another.
    return next as ComputerSeat;
  });
  const same = folders === script.folders && computer === script.computer;
  return {
    script: same ? script : { ...script, folders, computer },
    parts: computer === script.computer ? ['rules'] : ['rules', 'seats'],
  };
}

function ruleWith(
  rule: Rule,
  from: CounterRef,
  to: CounterRef | null,
  replace: (referent: Referent) => Referent | null | undefined,
): Rule {
  const conditions = rewritten(rule.conditions, (line) =>
    replaceReferents(line, GOAL_FIELDS[line.kind], replace),
  );
  const actions = rewritten(rule.actions, (line) =>
    replaceReferents(line, RESULT_FIELDS[line.kind], replace),
  );
  const prints = rule.objectiveCounter === from;
  if (conditions === rule.conditions && actions === rule.actions && !prints) return rule;
  const { objectiveCounter: _, ...plain } = rule;
  return {
    ...(prints ? plain : rule),
    ...(prints && to !== null ? { objectiveCounter: to } : {}),
    conditions,
    actions,
  };
}
