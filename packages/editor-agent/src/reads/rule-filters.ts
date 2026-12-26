import type { SubMapId } from '@open-northland/data';
import type { MapContent } from '@open-northland/editor/model';
import {
  type ActionLine,
  type ConditionLine,
  type Folder,
  GOAL_FIELDS,
  LINE_TARGETS,
  LINE_VALUES,
  type LineField,
  type LineValue,
  RESULT_FIELDS,
  type Rule,
} from '@open-northland/map-format';
import { z } from 'zod';
import { refusalLine } from '../call/index.js';
import { fieldNote } from '../catalogue/lines.js';
import { VALUE_TEXTS } from '../catalogue/values.js';
import { agentLines, type RuleReading } from '../script/index.js';
import { nearestWords, splitWords } from '../words/index.js';
import { scopedId } from './ids.js';
import { type QueryReading, selectByQuery } from './query.js';
import { scriptUsers } from './uses.js';

const Scalar = z.union([z.string(), z.number(), z.boolean()]);
type Scalar = z.infer<typeof Scalar>;

/** Every form a `where` value is written in, which its refusal names. */
const WHERE_FORMS =
  'a where value is a string, a number or true/false (a string ending in * matches every value it starts), or {"not": value}';

export const WhereArg = z.record(
  z.string(),
  z.union([Scalar, z.strictObject({ not: Scalar })], { error: WHERE_FORMS }),
);
export type Where = z.infer<typeof WhereArg>;

export const StateArg = z.strictObject({
  active: z.boolean().optional(),
  visible: z.boolean().optional(),
  objective: z.boolean().optional(),
  repeat: z.boolean().optional(),
  skip: z.boolean().optional(),
});
type State = z.infer<typeof StateArg>;

/** A `where` value ending in this matches every value it starts. */
const PREFIX_MARK = '*';
/** A kinds filter matching this few rules or fewer names the sibling kinds that would match more. An
 *  agent design value. */
const SIBLINGS_AT_MOST = 2;
/** How many sibling kinds an answer names, by spelling nearest the kinds asked. */
const MAX_SIBLINGS = 3;

type TypedLine = ConditionLine | ActionLine;

/** Every line kind of the format, each with its fields. */
export const KIND_FIELDS: ReadonlyMap<string, readonly LineField[]> = new Map([
  ...Object.entries(GOAL_FIELDS),
  ...Object.entries(RESULT_FIELDS),
]);

export interface Held {
  readonly rule: Rule;
  readonly folder: Folder;
  readonly run: number;
}

/** Whether `stored` is what `wanted` asks: the value, a start ending in `*`, or `{"not": value}`. */
function fieldHolds(stored: unknown, wanted: Where[string]): boolean {
  if (typeof wanted === 'object') return stored !== wanted.not;
  if (typeof wanted === 'string' && wanted.endsWith(PREFIX_MARK))
    return typeof stored === 'string' && stored.startsWith(wanted.slice(0, -PREFIX_MARK.length));
  return stored === wanted;
}

/** Whether `line` is of `kinds` (any kind where null) and holds every field `where` asks. */
export function lineMatches(
  line: TypedLine,
  kinds: ReadonlySet<string> | null,
  where: Where | null,
): boolean {
  if (kinds !== null && !kinds.has(line.kind)) return false;
  if (where === null) return true;
  const fields: Readonly<Record<string, unknown>> = line;
  return Object.entries(where).every(
    ([name, wanted]) => Object.hasOwn(fields, name) && fieldHolds(fields[name], wanted),
  );
}

/** Every `kinds` name a line kind and every `where` field one of theirs, else the refusals. */
export function lineFilterRefusals(kinds: readonly string[] | undefined, where: Where | undefined): string[] {
  const refusals: string[] = [];
  for (const kind of kinds ?? []) {
    if (KIND_FIELDS.has(kind)) continue;
    const near = nearestWords(kind, KIND_FIELDS.keys()).join(', ');
    refusals.push(refusalLine('unknownKind', `"${kind}" is no line kind. Nearest: ${near}.`));
  }
  const listed = (kinds ?? []).filter((kind) => KIND_FIELDS.has(kind));
  const fieldsOf = listed.length === 0 ? [...KIND_FIELDS.keys()] : listed;
  const known = new Set(fieldsOf.flatMap((kind) => KIND_FIELDS.get(kind)?.map((field) => field.name) ?? []));
  for (const name of Object.keys(where ?? {})) {
    if (known.has(name)) continue;
    const near = nearestWords(name, known).join(', ');
    const of = listed.length === 0 ? 'any line kind' : listed.join(' or ');
    refusals.push(refusalLine('unknownField', `where "${name}" is no field of ${of}. Nearest: ${near}.`));
  }
  return refusals;
}

/** A string written for a number. */
const NUMBER_TEXT = /^-?\d+$/;

/** The value types field `name` holds in the line kinds of `kinds`, or in any kind without them. */
function valuesOf(name: string, kinds: readonly string[] | undefined): readonly LineValue[] {
  const listed = (kinds ?? []).filter((kind) => KIND_FIELDS.has(kind));
  const of = listed.length === 0 ? [...KIND_FIELDS.keys()] : listed;
  const fields = of.flatMap((kind) => KIND_FIELDS.get(kind) ?? []);
  return [...new Set(fields.filter((field) => field.name === name).map((field) => field.value))];
}

/** Whether a field of `values` names an id of the call's scope, which an answer prints qualified. */
const namesScopeIds = (values: readonly LineValue[]): boolean =>
  values.some((value) => {
    const target = LINE_TARGETS[value];
    return target !== undefined && target !== 'subMap';
  });

/** Where a `where` value's ids are read: the map and the call's scope. */
export interface WhereScope {
  readonly map: MapContent;
  readonly scope: SubMapId | null;
}

type ValueRead =
  | { readonly ok: true; readonly value: Scalar }
  | { readonly ok: false; readonly refusal: string };

/**
 * `written` as a line stores it in a field of `values`: an id of the scope bare, as a line holds it
 * (one of another scope refused), and a number written as a string the number. A string no line holds
 * in such a field is refused, as it would match nothing.
 */
function storedValue(name: string, written: Scalar, values: readonly LineValue[], at: WhereScope): ValueRead {
  if (typeof written !== 'string' || values.length === 0) return { ok: true, value: written };
  const holds = (value: unknown) => values.some((type) => LINE_VALUES[type].safeParse(value).success);
  const ids = namesScopeIds(values);
  const prefix = written.endsWith(PREFIX_MARK);
  if (!prefix && holds(written)) return { ok: true, value: written };
  if (ids) {
    const bare = scopedId(at.map, at.scope, written);
    if (!bare.ok)
      return {
        ok: false,
        refusal: refusalLine(bare.refusal.code, `where "${name}": ${bare.refusal.message}`),
      };
    if (prefix || bare.id !== written) return { ok: true, value: bare.id };
  }
  if (prefix) return { ok: true, value: written };
  if (NUMBER_TEXT.test(written) && holds(Number(written))) return { ok: true, value: Number(written) };
  const takes = values.map((value) => `${value}: ${VALUE_TEXTS[value]}`).join('; ');
  const message = `where "${name}" got ${JSON.stringify(written)}, which no line holds there. It takes ${takes}.`;
  return { ok: false, refusal: refusalLine('badArgument', message) };
}

/** `where` with each value as the lines asked store it (see {@link storedValue}), and the refusals of
 *  values none of them can hold. */
export function readWhere(
  kinds: readonly string[] | undefined,
  where: Where,
  at: WhereScope,
): { readonly where: Where; readonly refusals: readonly string[] } {
  const read: Record<string, Where[string]> = {};
  const refusals: string[] = [];
  for (const [name, wanted] of Object.entries(where)) {
    const values = valuesOf(name, kinds);
    const scalar = typeof wanted === 'object' ? wanted.not : wanted;
    const stored = storedValue(name, scalar, values, at);
    if (!stored.ok) refusals.push(stored.refusal);
    else read[name] = typeof wanted === 'object' ? { not: stored.value } : stored.value;
  }
  return { where: read, refusals };
}

/** Whether `rule`'s own fields are what `state` asks; `repeat` true is any repeat. */
function stateHolds(rule: Rule, state: State): boolean {
  const own = {
    active: rule.active === true,
    visible: rule.visible === true,
    objective: rule.objective !== undefined,
    repeat: rule.repeat === true,
    skip: rule.skip === true,
  };
  return (Object.keys(own) as (keyof typeof own)[]).every(
    (key) => state[key] === undefined || state[key] === own[key],
  );
}

/** The filters of a call, each id known in the scope; null where the call sets none. */
export interface RuleFilters {
  readonly ids: readonly string[] | null;
  readonly folder: string | null;
  readonly kinds: ReadonlySet<string> | null;
  readonly where: Where | null;
  readonly state: State | null;
  readonly usesOf: string | null;
  readonly query: QueryReading | null;
}

/** The rules of `all` every filter keeps, in run order or by query rank, and what the answer notes. */
export function selectRules(
  all: readonly Held[],
  reading: RuleReading,
  filters: RuleFilters,
): { readonly held: readonly Held[]; readonly notes: readonly string[] } {
  let held = all;
  const notes: string[] = [];
  if (filters.ids !== null) {
    const wanted = new Set(filters.ids);
    held = held.filter(({ rule }) => wanted.has(rule.id));
  }
  if (filters.folder !== null) held = held.filter((entry) => entry.folder.id === filters.folder);
  const { kinds, where, state } = filters;
  if (state !== null) held = held.filter(({ rule }) => stateHolds(rule, state));
  if (kinds !== null || where !== null)
    held = held.filter(({ rule }) => agentLines(rule).some((line) => lineMatches(line, kinds, where)));
  if (filters.usesOf !== null) {
    const users = scriptUsers(reading.index, filters.usesOf);
    const rules = new Set(users.flatMap((user) => (user.kind === 'rule' ? [user.id] : [])));
    held = held.filter(({ rule }) => rules.has(rule.id));
    const plans = users.flatMap((user) => (user.kind === 'plan' ? [`seat ${user.seat}`] : []));
    if (plans.length > 0)
      notes.push(`Also named by the plan of ${plans.join(', ')}; read_players with seat reads a plan.`);
  }
  if (filters.query !== null) {
    const selected = selectByQuery(held, filters.query);
    held = selected.held;
    notes.push(...selected.notes);
  }
  return { held, notes };
}

/** The kinds a kinds filter's kind is a sibling of: of the same first word (`spawnPeople`,
 *  `spawnVehicle`), or nearest by spelling, each holding every field `where` asks. */
function siblingKinds(kinds: ReadonlySet<string>, where: Where | null): readonly string[] {
  const wanted = Object.keys(where ?? {});
  const fits = (kind: string) =>
    !kinds.has(kind) &&
    wanted.every((name) => KIND_FIELDS.get(kind)?.some((field) => field.name === name) === true);
  const siblings = new Set<string>();
  for (const kind of kinds) {
    const [stem] = splitWords(kind);
    for (const other of KIND_FIELDS.keys())
      if (fits(other) && stem !== undefined && splitWords(other)[0] === stem) siblings.add(other);
    for (const near of nearestWords(kind, [...KIND_FIELDS.keys()].filter(fits))) siblings.add(near);
  }
  return [...siblings];
}

/**
 * Where a kinds filter kept no rule or a few, the sibling kinds that the rest of the filter would keep
 * more rules with: `0 rules; 6 rules match with kind spawnVehicle`.
 */
export function siblingNote(
  all: readonly Held[],
  reading: RuleReading,
  filters: RuleFilters,
  found: number,
): { readonly text: string; readonly kinds: readonly string[] } | null {
  const { kinds } = filters;
  if (kinds === null || found > SIBLINGS_AT_MOST) return null;
  const counted = siblingKinds(kinds, filters.where)
    .map((kind) => ({
      kind,
      count: selectRules(all, reading, { ...filters, kinds: new Set([kind]) }).held.length,
    }))
    .filter(({ count }) => count > found)
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_SIBLINGS);
  if (counted.length === 0) return null;
  const listed = counted
    .map(({ kind, count }) => `${count} ${count === 1 ? 'rule matches' : 'rules match'} with kind ${kind}`)
    .join('; ');
  const text = `${found === 1 ? '1 rule' : `${found} rules`} of ${[...kinds].join(' or ')}; ${listed}.`;
  return { text, kinds: counted.map(({ kind }) => kind) };
}

/** What each `where` field means in each kind asked, where the catalogue notes it. */
export function whereNotes(kinds: readonly string[], where: Where | null): readonly string[] {
  if (where === null) return [];
  return Object.keys(where).flatMap((name) =>
    kinds.flatMap((kind) => {
      const note = fieldNote(kind, name);
      return note === undefined ? [] : [`"${name}" in ${kind}: ${note}`];
    }),
  );
}
