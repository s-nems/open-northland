import { MAP_AI_CONDITION_SLOTS, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import {
  type AreaId,
  type Group,
  type GroupId,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  type Place,
  type PointId,
  type ScriptDocument,
  type SignalId,
  type SquareId,
  type TributeId,
  type Unit,
  type UnitId,
} from '@open-northland/data/map-format';
import type { ModelPart } from '../../model/index.js';
import { nextId } from '../../model/index.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { inserted, storedLabel } from './rules.js';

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
/** The unit kind each group kind holds. */
const MEMBER_KIND = {
  people: 'person',
  vehicles: 'vehicle',
  buildings: 'building',
  animals: 'animal',
} as const satisfies Record<GroupKind, Unit['kind']>;
/** Buildings and animals share the game's `objectId` numbers (FORMAT.md "Script document"). */
const NUMBER_SPACE: Readonly<Record<GroupKind, readonly GroupKind[]>> = {
  people: ['people'],
  vehicles: ['vehicles'],
  buildings: ['buildings', 'animals'],
  animals: ['buildings', 'animals'],
};
/** 0 is never a group: it stands for everything never given one. */
const FIRST_GROUP_NUMBER = 1;
const FIRST_SLOT = 0;

const RULES: readonly ModelPart[] = ['rules'];
const MEMBERS: readonly ModelPart[] = ['units', 'rules'];

/** Why a new tribute or signal was not made: every slot is taken. */
type ThingRefusal = 'noFreeSlot';
/** Why a tribute or signal keeps the name it has: another of its kind has the name. */
export type LabelRefusal = 'taken';

/** A new thing of the script and its id. */
export type NewThing<Id> = ScriptEdit & { readonly id: Id };
/** A new tribute or signal, or why there is none, the script unchanged. */
export type NewSlotThing<Id> = ScriptEdit & { readonly id: Id | null; readonly refused: ThingRefusal | null };

const edit = (base: ScriptDocument, script: ScriptDocument, step: RuleStep, parts = RULES): ScriptEdit => ({
  base,
  script,
  step: ruleStep(step),
  parts,
});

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

/** The lowest slot below `slots` no row of `rows` takes; null when every one is taken. */
function freeSlot(rows: readonly { readonly slot: number }[], slots: number): number | null {
  const slot = lowestFree(
    rows.map((row) => row.slot),
    FIRST_SLOT,
  );
  return slot < slots ? slot : null;
}

/** The script with a new place where `place` says, named `label`, under the next free id of its kind. */
export function addPlace(
  script: ScriptDocument,
  place: NewPlace,
  label: string | undefined,
): NewThing<PointId | AreaId | SquareId> {
  const taken = script.places.filter((each) => each.kind === place.kind).map((each) => each.id);
  const id = nextId(PLACE_PREFIX[place.kind], taken);
  // The id takes the prefix of the place's own kind.
  const added = named({ id, ...place }, label) as Place;
  const places = inserted(script.places, script.places.length, added, MAX_LONG_LIST_ENTRIES);
  return { ...edit(script, { ...script, places }, PLACE_STEP[place.kind]), id };
}

/**
 * The script with a new empty group of `kind` named `label`, under the next free id and the lowest
 * number its kind's number space lacks. An editor design value: numbers fill from 1 upwards.
 */
export function addGroup(
  script: ScriptDocument,
  kind: GroupKind,
  label: string | undefined,
): NewThing<GroupId> {
  const id = nextId(
    'g',
    script.groups.map((group) => group.id),
  );
  const space = NUMBER_SPACE[kind];
  const number = lowestFree(
    script.groups.filter((group) => space.includes(group.kind)).map((group) => group.number),
    FIRST_GROUP_NUMBER,
  );
  const added: Group = named({ id, kind, number }, label);
  const groups = inserted(script.groups, script.groups.length, added, MAX_LONG_LIST_ENTRIES);
  return { ...edit(script, { ...script, groups }, 'newGroup'), id };
}

/** The script with a new tribute named `label` at the lowest free slot of the game's 40. */
export function addTribute(script: ScriptDocument, label: string | undefined): NewSlotThing<TributeId> {
  const slot = freeSlot(script.tributes, MISSION_TRIBUTE_SLOTS);
  if (slot === null) return { ...edit(script, script, 'newTribute'), id: null, refused: 'noFreeSlot' };
  const id = nextId(
    'tr',
    script.tributes.map((tribute) => tribute.id),
  );
  const tributes = inserted(
    script.tributes,
    script.tributes.length,
    named({ id, slot }, label),
    MAX_LIST_ENTRIES,
  );
  return { ...edit(script, { ...script, tributes }, 'newTribute'), id, refused: null };
}

/** The script with a new signal named `label` at the lowest slot 0..99 no other signal takes. */
export function addSignal(script: ScriptDocument, label: string | undefined): NewSlotThing<SignalId> {
  const slot = freeSlot(script.signals, MAP_AI_CONDITION_SLOTS);
  if (slot === null) return { ...edit(script, script, 'newSignal'), id: null, refused: 'noFreeSlot' };
  const id = nextId(
    'sg',
    script.signals.map((signal) => signal.id),
  );
  const signals = inserted(
    script.signals,
    script.signals.length,
    named({ id, slot }, label),
    MAX_LIST_ENTRIES,
  );
  return { ...edit(script, { ...script, signals }, 'newSignal'), id, refused: null };
}

/** `rows` with row `id` named `label`, or null when no row is `id`; an empty label leaves it unnamed,
 *  and a name another row has is refused. */
function renamed<Row extends { readonly id: string; readonly label?: string | undefined }>(
  rows: Row[],
  id: string,
  label: string,
): Row[] | LabelRefusal | null {
  const at = rows.findIndex((row) => row.id === id);
  const row = rows[at];
  if (row === undefined) return null;
  const name = storedLabel(label);
  if (row.label === name) return rows;
  if (name !== undefined && labelTaken(rows, name, id)) return 'taken';
  const { label: _, ...unnamed } = row;
  // Only the optional name changes, so the row stays of its own shape.
  const next = (name === undefined ? unnamed : { ...unnamed, label: name }) as Row;
  return rows.map((each, index) => (index === at ? next : each));
}

/**
 * Tribute or signal `id` named `label`; an empty label leaves it unnamed. A name another tribute, or
 * another signal, has already is refused, as the dialog that names a new one refuses it, and the script
 * stays as it was.
 */
export function setSlotThingLabel(
  script: ScriptDocument,
  id: TributeId | SignalId,
  label: string,
): ScriptEdit & { readonly refused: LabelRefusal | null } {
  const tributes = renamed(script.tributes, id, label);
  if (tributes !== null) {
    if (tributes === 'taken') return { ...edit(script, script, 'tributeLabel'), refused: 'taken' };
    const next = tributes === script.tributes ? script : { ...script, tributes };
    return { ...edit(script, next, 'tributeLabel'), refused: null };
  }
  const signals = renamed(script.signals, id, label);
  if (signals === null) throw new Error(`rules: the script has no tribute or signal ${id}`);
  if (signals === 'taken') return { ...edit(script, script, 'signalLabel'), refused: 'taken' };
  const next = signals === script.signals ? script : { ...script, signals };
  return { ...edit(script, next, 'signalLabel'), refused: null };
}

/** Whether placed unit `unit` is of the kind group `group` holds. */
export function holds(group: Group, unit: Unit): boolean {
  return unit.kind === MEMBER_KIND[group.kind];
}

/** The script with placed unit `unit` in group `group`, which must hold units of its kind. */
export function joinGroup(script: ScriptDocument, unit: UnitId, group: GroupId): ScriptEdit {
  const target = script.groups.find((each) => each.id === group);
  if (target === undefined) throw new Error(`rules: the script has no group ${group}`);
  const at = script.units.findIndex((each) => each.id === unit);
  const placed = script.units[at];
  if (placed === undefined) throw new Error(`rules: the script has no unit ${unit}`);
  if (!holds(target, placed)) throw new RangeError(`rules: group ${group} holds no ${placed.kind}`);
  if ('group' in placed && placed.group === group) return edit(script, script, 'joinGroup', MEMBERS);
  // A unit of a group's kind is never a signpost, the one kind without a group.
  const joined = { ...placed, group } as Unit;
  const units = script.units.map((each, index) => (index === at ? joined : each));
  return edit(script, { ...script, units }, 'joinGroup', MEMBERS);
}

/** The script with placed unit `unit` in no group. */
export function leaveGroup(script: ScriptDocument, unit: UnitId): ScriptEdit {
  const at = script.units.findIndex((each) => each.id === unit);
  const placed = script.units[at];
  if (placed === undefined) throw new Error(`rules: the script has no unit ${unit}`);
  if (!('group' in placed) || placed.group === undefined) return edit(script, script, 'leaveGroup', MEMBERS);
  const { group: _, ...left } = placed;
  // The unit keeps its kind; only its group goes.
  const units = script.units.map((each, index) => (index === at ? (left as Unit) : each));
  return edit(script, { ...script, units }, 'leaveGroup', MEMBERS);
}
