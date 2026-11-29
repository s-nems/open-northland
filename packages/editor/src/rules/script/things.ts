import { MAP_AI_CONDITION_SLOTS, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import {
  type AreaId,
  type Group,
  type GroupId,
  INT32_MAX,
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
import { freeId } from '../../model/index.js';
import type { ScriptThing } from './delete.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { inserted, rewritten, storedLabel } from './rules.js';

type Unnamed<Row> = Row extends unknown ? Omit<Row, 'id' | 'label'> : never;

/** A place before it has an id and a name: its kind, its node and, for an area or a square, its size. */
export type NewPlace = Unnamed<Place>;
export type PlaceKind = Place['kind'];
export type GroupKind = Group['kind'];

export const PLACE_PREFIX = { point: 'p', area: 'a', square: 'sq' } as const satisfies Record<
  PlaceKind,
  string
>;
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
/** Buildings and animals share the game's `objectId` numbers (MAP-FORMAT.md "Script document"). */
export const NUMBER_SPACE: Readonly<Record<GroupKind, readonly GroupKind[]>> = {
  people: ['people'],
  vehicles: ['vehicles'],
  buildings: ['buildings', 'animals'],
  animals: ['buildings', 'animals'],
};
/** 0 is never a group: it stands for everything never given one. */
export const FIRST_GROUP_NUMBER = 1;
const FIRST_SLOT = 0;

const RULES: readonly ModelPart[] = ['rules'];
const MEMBERS: readonly ModelPart[] = ['units', 'rules'];

/** Why a new thing was not made, the script unchanged: every slot of a tribute or a signal is taken, its
 *  kind's ids ran out, or its list holds as many as the format takes. */
export type ThingRefusal = 'noFreeSlot' | 'noFreeId' | 'listFull';
/** Why a tribute or signal keeps the name it has: another of its kind has the name. */
export type LabelRefusal = 'taken';

/** A new thing of the script and its id, or why there is none. */
export type NewThing<Id> = ScriptEdit & { readonly id: Id | null; readonly refused: ThingRefusal | null };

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

/** The lowest slot below `slots` no row of `rows` takes; null when every one is taken. */
function freeSlot(rows: readonly { readonly slot: number }[], slots: number): number | null {
  const slot = lowestFree(
    rows.map((row) => row.slot),
    FIRST_SLOT,
  );
  return slot < slots ? slot : null;
}

/** The next free id of a place of `kind`, or null once its ids ran out. */
export function freePlaceId(script: ScriptDocument, kind: PlaceKind) {
  const taken = script.places.filter((each) => each.kind === kind).map((each) => each.id);
  return freeId(PLACE_PREFIX[kind], taken);
}

/** Why a new place of `kind` cannot be added now, or null: its ids ran out, or the list is full. */
export function placeRefusal(script: ScriptDocument, kind: PlaceKind): ThingRefusal | null {
  if (script.places.length >= MAX_LONG_LIST_ENTRIES) return 'listFull';
  return freePlaceId(script, kind) === null ? 'noFreeId' : null;
}

/** Why a new group cannot be added now, or null: the group ids ran out, or the list is full. */
export function groupRefusal(script: ScriptDocument): ThingRefusal | null {
  if (script.groups.length >= MAX_LONG_LIST_ENTRIES) return 'listFull';
  return freeGroupId(script) === null ? 'noFreeId' : null;
}

export function freeGroupId(script: ScriptDocument) {
  return freeId(
    'g',
    script.groups.map((group) => group.id),
  );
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
 * The script with a new empty group of `kind` named `label`, under the next free id and the lowest
 * number its kind's number space lacks, and no group of a kind of `apart` carries either. An editor design
 * value: numbers fill from 1 upwards.
 */
export function addGroup(
  script: ScriptDocument,
  kind: GroupKind,
  label: string | undefined,
  apart: readonly GroupKind[] = [],
): NewThing<GroupId> {
  const space = [...NUMBER_SPACE[kind], ...apart];
  const number = lowestFree(
    script.groups.filter((group) => space.includes(group.kind)).map((group) => group.number),
    FIRST_GROUP_NUMBER,
  );
  return addNumberedGroup(script, kind, number, label);
}

/** The script with a new empty group of `kind` under number `number`, named `label`, under the next free
 *  id. */
export function addNumberedGroup(
  script: ScriptDocument,
  kind: GroupKind,
  number: number,
  label: string | undefined,
): NewThing<GroupId> {
  const id = freeGroupId(script);
  const row = (free: GroupId): Group => named({ id: free, kind, number }, label);
  const put = (groups: Group[]) => ({ ...script, groups });
  return appended(script, script.groups, MAX_LONG_LIST_ENTRIES, id, row, put, 'newGroup');
}

/** The other groups the game cannot tell from `group`: those of its number space under its number, as
 *  an original map can hold them. */
export function numberTwins(groups: readonly Group[], group: Group): readonly Group[] {
  const space = NUMBER_SPACE[group.kind];
  return groups.filter(
    (other) => other.id !== group.id && other.number === group.number && space.includes(other.kind),
  );
}

/** Whether a slot of the game's is left for a new tribute or signal. */
export function hasFreeSlot(script: ScriptDocument, list: 'tributes' | 'signals'): boolean {
  return (
    freeSlot(script[list], list === 'tributes' ? MISSION_TRIBUTE_SLOTS : MAP_AI_CONDITION_SLOTS) !== null
  );
}

/** The script with a new tribute named `label` at the lowest free slot of the game's 40. */
export function addTribute(script: ScriptDocument, label: string | undefined): NewThing<TributeId> {
  const slot = freeSlot(script.tributes, MISSION_TRIBUTE_SLOTS);
  if (slot === null) return { ...edit(script, script, 'newTribute'), id: null, refused: 'noFreeSlot' };
  return addTributeAt(script, slot, label);
}

/** The script with a new tribute named `label` at slot `slot`, which no tribute takes yet. */
export function addTributeAt(
  script: ScriptDocument,
  slot: number,
  label: string | undefined,
): NewThing<TributeId> {
  const id = freeId(
    'tr',
    script.tributes.map((tribute) => tribute.id),
  );
  const row = (free: TributeId) => named({ id: free, slot }, label);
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
  const id = freeId(
    'sg',
    script.signals.map((signal) => signal.id),
  );
  const row = (free: SignalId) => named({ id: free, slot }, label);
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
 * Place, group, tribute or signal `id` named `label`; an empty label leaves it unnamed. A name another
 * of its kind has already is refused (a place or a group among those of its own kind, a tribute among
 * the tributes, a signal among the signals), as the dialog that names a new one refuses it, and the
 * script stays as it was.
 */
export function setThingLabel(
  script: ScriptDocument,
  id: ScriptThing,
  label: string,
): ScriptEdit & { readonly refused: LabelRefusal | null } {
  const lists = [
    ['places', 'placeLabel', renamed(script.places, id, label, sameKind)],
    ['groups', 'groupLabel', renamed(script.groups, id, label, sameKind)],
    ['tributes', 'tributeLabel', renamed(script.tributes, id, label, anyRow)],
    ['signals', 'signalLabel', renamed(script.signals, id, label, anyRow)],
  ] as const;
  for (const [list, step, rows] of lists) {
    if (rows === null) continue;
    if (rows === 'taken') return { ...edit(script, script, step), refused: 'taken' };
    const next = rows === script[list] ? script : { ...script, [list]: rows };
    return { ...edit(script, next, step), refused: null };
  }
  throw new Error(`rules: the script has no place, group, tribute or signal ${id}`);
}

/** Where a place lies: its node and, for an area or a square, its size in hexes. */
export interface PlaceSpot {
  readonly hx: number;
  readonly hy: number;
  /** An area's range or a square's half side; a point has none. */
  readonly size?: number;
}

const MOVE_STEP = { point: 'movePoint', area: 'moveArea', square: 'moveSquare' } as const satisfies Record<
  PlaceKind,
  RuleStep
>;
const SIZE_STEP = { area: 'areaRange', square: 'squareHalf' } as const satisfies Record<
  Exclude<PlaceKind, 'point'>,
  RuleStep
>;

/** The size place `place` reaches, 0 for a point. */
export function placeSize(place: Place): number {
  return place.kind === 'area' ? place.range : place.kind === 'square' ? place.half : 0;
}

/** An area's range or a square's half side as the game reads it, in hexes: 0 holds the centre alone,
 *  and a size past the map's edge reaches the whole map. */
export const PLACE_SIZE = { min: 0, max: INT32_MAX } as const;

/** A map's half-cell lattice, `width` by `height` nodes. */
export interface Lattice {
  readonly width: number;
  readonly height: number;
}

/**
 * The size of an area or a square that reaches the whole map from anywhere on it, whatever reads it: the
 * lattice's width and height in nodes together, the range past which the game reveals the whole map. A
 * tint's disc and a computer plan's range reach less far than a rule's range of the same number.
 */
export function wholeMapSize(nodes: Lattice): number {
  return nodes.width + nodes.height;
}

/** Whether area or square `place` reaches the whole map ({@link wholeMapSize}); a point never. */
export function coversMap(place: Place, nodes: Lattice): boolean {
  return place.kind !== 'point' && placeSize(place) >= wholeMapSize(nodes);
}

/**
 * Place `id` at `spot`: its node and, for an area or a square, its size when `spot` gives one. The step
 * names a move when the node changes, else the new size; the script stays as it was when neither does.
 * Every rule that names the place follows it.
 */
export function setPlaceSpot(
  script: ScriptDocument,
  id: PointId | AreaId | SquareId,
  spot: PlaceSpot,
): ScriptEdit {
  const at = script.places.findIndex((place) => place.id === id);
  const place = script.places[at];
  if (place === undefined) throw new Error(`rules: the script has no place ${id}`);
  const { hx, hy, size = placeSize(place) } = spot;
  if (![hx, hy, size].every(Number.isInteger) || size < 0)
    throw new RangeError(`rules: no place at ${hx}, ${hy} of size ${size}`);
  const moved = hx !== place.hx || hy !== place.hy;
  const step = moved || place.kind === 'point' ? MOVE_STEP[place.kind] : SIZE_STEP[place.kind];
  if (!moved && size === placeSize(place)) return edit(script, script, step);
  const next: Place =
    place.kind === 'point'
      ? { ...place, hx, hy }
      : place.kind === 'area'
        ? { ...place, hx, hy, range: size }
        : { ...place, hx, hy, half: size };
  const places = script.places.map((each, index) => (index === at ? next : each));
  return edit(script, { ...script, places }, step);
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

/** The script with every placed unit of group `id` in no group; a rule that puts people into the group
 *  still does. */
export function emptyGroup(script: ScriptDocument, id: GroupId): ScriptEdit {
  if (!script.groups.some((group) => group.id === id))
    throw new Error(`rules: the script has no group ${id}`);
  const units = rewritten(script.units, (unit) => {
    if (!('group' in unit) || unit.group !== id) return unit;
    const { group: _, ...left } = unit;
    // The unit keeps its kind; only its group goes.
    return left as Unit;
  });
  return edit(script, units === script.units ? script : { ...script, units }, 'emptyGroup', MEMBERS);
}

/**
 * The script with people group `id` dressing every member the map places in it in the recipes
 * `palettes`, laid in order over the look the game gives each; none leaves the game's own look. A group
 * of another kind, or one that already wears exactly these, is left as it is.
 */
export function setGroupPalettes(
  script: ScriptDocument,
  id: GroupId,
  palettes: readonly string[],
): ScriptEdit {
  const groups = rewritten(script.groups, (group) => {
    if (group.id !== id || group.kind !== 'people') return group;
    const held = group.palettes ?? [];
    if (held.length === palettes.length && held.every((recipe, at) => recipe === palettes[at])) return group;
    const { palettes: _, ...rest } = group;
    return palettes.length === 0 ? rest : { ...rest, palettes: [...palettes] };
  });
  return edit(script, groups === script.groups ? script : { ...script, groups }, 'groupClothing');
}

/** The placed units of each group, in placement order. */
export function groupMembers(units: readonly Unit[]): ReadonlyMap<GroupId, readonly Unit[]> {
  const members = new Map<GroupId, Unit[]>();
  for (const unit of units) {
    if (!('group' in unit) || unit.group === undefined) continue;
    const held = members.get(unit.group);
    if (held === undefined) members.set(unit.group, [unit]);
    else held.push(unit);
  }
  return members;
}
