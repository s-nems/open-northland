import { KEEP_GROUP_NUMBER, MAP_AI_CONDITION_SLOTS, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import {
  type AreaId,
  type CounterId,
  GROUP_ID_PREFIXES,
  type Group,
  type GroupId,
  idNumber,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  numberedGroup,
  type Place,
  type PointId,
  type ScriptDocument,
  type SignalId,
  type SquareId,
  type TributeId,
} from '@open-northland/map-format';
import { freeId } from '../../model/index.js';
import type { ScriptThing } from './delete.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { inserted, ruleEdit, storedLabel } from './rules.js';

type Unnamed<Row> = Row extends unknown ? Omit<Row, 'id' | 'label'> : never;

/** A place before it has an id and a name: its kind, its node and, for an area or a square, its size. */
export type NewPlace = Unnamed<Place>;
export type PlaceKind = Place['kind'];
export type GroupKind = Group['kind'];

const PLACE_PREFIX = { point: 'p', area: 'a', square: 'sq' } as const satisfies Record<PlaceKind, string>;
const PLACE_STEP = { point: 'newPoint', area: 'newArea', square: 'newSquare' } as const satisfies Record<
  PlaceKind,
  RuleStep
>;
const FIRST_SLOT = 0;

/** Why a new thing was not made, the script unchanged: every slot of a tribute or a signal is taken, its
 *  kind's ids ran out, or its list holds as many as the format takes. */
export type ThingRefusal = 'noFreeSlot' | 'noFreeId' | 'listFull';
/** Why a tribute or signal keeps the name it has: another of its kind has the name. */
export type LabelRefusal = 'taken';

/** A new thing of the script and its id, or why there is none. */
export type NewThing<Id> = ScriptEdit & { readonly id: Id | null; readonly refused: ThingRefusal | null };

const edit = (base: ScriptDocument, script: ScriptDocument, step: RuleStep): ScriptEdit =>
  ruleEdit(base, script, ruleStep(step));

/** `row` with `label` as its name; an empty label leaves it unnamed. */
function named<Row extends object>(row: Row, label: string | undefined): Row & { readonly label?: string } {
  const name = storedLabel(label);
  return name === undefined ? row : { ...row, label: name };
}

/** Whether a row of `rows` other than row `except` has the name `name`. */
export function labelTaken(
  rows: readonly { readonly id: string; readonly label?: string | undefined }[],
  name: string,
  except?: string,
): boolean {
  return rows.some((row) => row.label === name && row.id !== except);
}

/** The lowest whole number from `first` that `taken` lacks. */
function lowestFree(taken: Iterable<number>, first: number): number {
  const used = new Set(taken);
  let free = first;
  while (used.has(free)) free += 1;
  return free;
}

/** The edit that adds row `row` of id `id` at the end of `rows`, which takes at most `max`, through
 *  `put`; refused once the id or the room ran out. */
function appended<Id extends string, Row>(
  script: ScriptDocument,
  rows: readonly Row[],
  max: number,
  id: Id | null,
  row: (id: Id) => Row,
  put: (rows: Row[]) => ScriptDocument,
  step: RuleStep,
): NewThing<Id> {
  const refused = id === null ? 'noFreeId' : rows.length >= max ? 'listFull' : null;
  if (id === null || refused !== null) return { ...edit(script, script, step), id: null, refused };
  return { ...edit(script, put(inserted(rows, rows.length, row(id), max)), step), id, refused: null };
}

/** The lowest slot below `slots` no id of `rows` carries; null when every one is taken. */
function freeSlot(rows: readonly { readonly id: string }[], slots: number): number | null {
  const slot = lowestFree(
    rows.map((row) => idNumber(row.id)),
    FIRST_SLOT,
  );
  return slot < slots ? slot : null;
}

/** The next free id of a place of `kind`, or null once its ids ran out. */
function freePlaceId(script: ScriptDocument, kind: PlaceKind) {
  const taken = script.places.filter((each) => each.kind === kind).map((each) => each.id);
  return freeId(PLACE_PREFIX[kind], taken);
}

/** Why a new place of `kind` cannot be added now, or null: its ids ran out, or the list is full. */
export function placeRefusal(script: ScriptDocument, kind: PlaceKind): ThingRefusal | null {
  if (script.places.length >= MAX_LONG_LIST_ENTRIES) return 'listFull';
  return freePlaceId(script, kind) === null ? 'noFreeId' : null;
}

/** Why no new group can be added now, or null: the list is full. A kind whose numbers ran out refuses
 *  its new group itself ({@link addGroup}). */
export function groupRefusal(script: ScriptDocument): ThingRefusal | null {
  return script.groups.length >= MAX_LONG_LIST_ENTRIES ? 'listFull' : null;
}

/** The number a new group of `kind` takes: one past the largest its number space and the spaces of
 *  `apart` carry, never the number `keep` stands for; null once the numbers ran out. */
function freeGroupNumber(
  script: ScriptDocument,
  kind: GroupKind,
  apart: readonly GroupKind[],
): number | null {
  const prefix = GROUP_ID_PREFIXES[kind];
  const spaces = new Set([kind, ...apart].map((each) => GROUP_ID_PREFIXES[each]));
  const taken = script.groups
    .filter((group) => spaces.has(GROUP_ID_PREFIXES[group.kind]))
    .map((group) => `${prefix}${idNumber(group.id)}`);
  const free = freeId(prefix, taken);
  if (free === null || idNumber(free) !== KEEP_GROUP_NUMBER) return free === null ? null : idNumber(free);
  const past = freeId(prefix, [...taken, free]);
  return past === null ? null : idNumber(past);
}

/** The script with a new place where `place` says, named `label`, under the next free id of its kind. */
export function addPlace(
  script: ScriptDocument,
  place: NewPlace,
  label: string | undefined,
): NewThing<PointId | AreaId | SquareId> {
  const id = freePlaceId(script, place.kind);
  // The id takes the prefix of the place's own kind.
  const row = (free: string) => named({ id: free, ...place }, label) as Place;
  const put = (places: Place[]) => ({ ...script, places });
  return appended(script, script.places, MAX_LONG_LIST_ENTRIES, id, row, put, PLACE_STEP[place.kind]);
}

/**
 * The script with a new empty group of `kind` named `label`, under the next free number of its kind's
 * number space that no group of a kind of `apart` carries either.
 */
export function addGroup(
  script: ScriptDocument,
  kind: GroupKind,
  label: string | undefined,
  apart: readonly GroupKind[] = [],
): NewThing<GroupId> {
  const number = freeGroupNumber(script, kind, apart);
  if (number === null) return { ...edit(script, script, 'newGroup'), id: null, refused: 'noFreeId' };
  const group: Group = named(numberedGroup(kind, number), label);
  const put = (groups: Group[]) => ({ ...script, groups });
  return appended(script, script.groups, MAX_LONG_LIST_ENTRIES, group.id, () => group, put, 'newGroup');
}

/** Whether a slot of the game's is left for a new tribute or signal. */
export function hasFreeSlot(script: ScriptDocument, list: 'tributes' | 'signals'): boolean {
  return (
    freeSlot(script[list], list === 'tributes' ? MISSION_TRIBUTE_SLOTS : MAP_AI_CONDITION_SLOTS) !== null
  );
}

/** The prefix of a counter's id. */
const COUNTER_PREFIX = 'ct';
/** Where a new counter starts: at nothing counted. Editor design value. */
export const NEW_COUNTER_START = 0;

/** The script with a new counter named `label` starting at `start`, under the next free id. */
export function addCounter(
  script: ScriptDocument,
  label: string | undefined,
  start = NEW_COUNTER_START,
): NewThing<CounterId> {
  const counters = script.counters ?? [];
  const id = freeId(
    COUNTER_PREFIX,
    counters.map((counter) => counter.id),
  ) as CounterId | null;
  const row = (free: CounterId) => named({ id: free, start }, label);
  const put = (rows: NonNullable<ScriptDocument['counters']>) => ({ ...script, counters: rows });
  return appended(script, counters, MAX_LIST_ENTRIES, id, row, put, 'newCounter');
}

/** The script with counter `id` starting at `start`; the same script when it starts there already. */
export function setCounterStart(script: ScriptDocument, id: CounterId, start: number): ScriptEdit {
  const counters = script.counters ?? [];
  const at = counters.findIndex((counter) => counter.id === id);
  const counter = counters[at];
  if (counter === undefined) throw new Error(`rules: the script has no counter ${id}`);
  if (counter.start === start) return edit(script, script, 'counterStart');
  const next = counters.map((each, index) => (index === at ? { ...each, start } : each));
  return edit(script, { ...script, counters: next }, 'counterStart');
}

/** The script with a new tribute named `label` at the lowest free slot of the game's 40. */
export function addTribute(script: ScriptDocument, label: string | undefined): NewThing<TributeId> {
  const slot = freeSlot(script.tributes, MISSION_TRIBUTE_SLOTS);
  if (slot === null) return { ...edit(script, script, 'newTribute'), id: null, refused: 'noFreeSlot' };
  return addTributeAt(script, slot, label);
}

/** The script with a new tribute named `label` at slot `slot`, which no tribute takes yet. */
function addTributeAt(script: ScriptDocument, slot: number, label: string | undefined): NewThing<TributeId> {
  const id: TributeId = `tr${slot}`;
  const row = (free: TributeId) => named({ id: free }, label);
  const put = (tributes: ScriptDocument['tributes']) => ({ ...script, tributes });
  return appended(script, script.tributes, MAX_LIST_ENTRIES, id, row, put, 'newTribute');
}

/** The script with a new signal named `label` at the lowest slot 0..99 no other signal takes. */
export function addSignal(script: ScriptDocument, label: string | undefined): NewThing<SignalId> {
  const slot = freeSlot(script.signals, MAP_AI_CONDITION_SLOTS);
  if (slot === null) return { ...edit(script, script, 'newSignal'), id: null, refused: 'noFreeSlot' };
  return addSignalAt(script, slot, label);
}

/** The script with a new signal named `label` at slot `slot`, which no signal takes yet. */
export function addSignalAt(
  script: ScriptDocument,
  slot: number,
  label: string | undefined,
): NewThing<SignalId> {
  const id: SignalId = `sg${slot}`;
  const row = (free: SignalId) => named({ id: free }, label);
  const put = (signals: ScriptDocument['signals']) => ({ ...script, signals });
  return appended(script, script.signals, MAX_LIST_ENTRIES, id, row, put, 'newSignal');
}

/** `rows` with row `id` named `label`, or null when no row is `id`; an empty label leaves it unnamed,
 *  and a name another row of its kind (`kin`) has is refused. */
function renamed<Row extends { readonly id: string; readonly label?: string | undefined }>(
  rows: Row[],
  id: string,
  label: string,
  kin: (row: Row, other: Row) => boolean,
): Row[] | LabelRefusal | null {
  const at = rows.findIndex((row) => row.id === id);
  const row = rows[at];
  if (row === undefined) return null;
  const name = storedLabel(label);
  if (row.label === name) return rows;
  if (
    name !== undefined &&
    labelTaken(
      rows.filter((other) => kin(row, other)),
      name,
      id,
    )
  )
    return 'taken';
  const { label: _, ...unnamed } = row;
  // Only the optional name changes, so the row stays of its own shape.
  const next = (name === undefined ? unnamed : { ...unnamed, label: name }) as Row;
  return rows.map((each, index) => (index === at ? next : each));
}

const sameKind = (row: { readonly kind: string }, other: { readonly kind: string }): boolean =>
  row.kind === other.kind;
const anyRow = (): boolean => true;

/**
 * Place, group, tribute, signal or counter `id` named `label`; an empty label leaves it unnamed. A name
 * another of its kind has already is refused (a place or a group among those of its own kind, a
 * tribute among the tributes, a signal among the signals, a counter among the counters), as the dialog
 * that names a new one refuses it, and the script stays as it was.
 */
export function setThingLabel(
  script: ScriptDocument,
  id: ScriptThing,
  label: string,
): ScriptEdit & { readonly refused: LabelRefusal | null } {
  const counters = script.counters ?? [];
  const lists = [
    ['places', 'placeLabel', script.places, renamed(script.places, id, label, sameKind)],
    ['groups', 'groupLabel', script.groups, renamed(script.groups, id, label, sameKind)],
    ['tributes', 'tributeLabel', script.tributes, renamed(script.tributes, id, label, anyRow)],
    ['signals', 'signalLabel', script.signals, renamed(script.signals, id, label, anyRow)],
    ['counters', 'counterLabel', counters, renamed(counters, id, label, anyRow)],
  ] as const;
  for (const [list, step, before, rows] of lists) {
    if (rows === null) continue;
    if (rows === 'taken') return { ...edit(script, script, step), refused: 'taken' };
    const next = rows === before ? script : { ...script, [list]: rows };
    return { ...edit(script, next, step), refused: null };
  }
  throw new Error(`rules: the script has no place, group, tribute, signal or counter ${id}`);
}
