import { type Language, MISSION_GUI_MARKERS } from '@open-northland/data';
import {
  GOAL_FIELDS,
  type LineField,
  RESULT_FIELDS,
  type StringsDocument,
  storedIn,
  type TextId,
  type TypedGoal,
  type TypedResult,
} from '@open-northland/data/map-format';
import type { RecordChange } from '../history/index.js';
import { newTextId, writeRecord } from '../texts/records.js';
import { SEAT_TRIBE } from './catalogue.js';
import type { GroupKind, PlaceKind } from './script/things.js';
import { goalRow, type RowView, resultRow } from './sentences/line.js';
import type { SentenceNames } from './sentences/values.js';

/** The largest number a script field holds. */
const INT32_MAX = 2 ** 31 - 1;
/** The bits of a mask a field names one of. */
const MASK_BITS = 32;
/** The job an animal of `SetAnimal` takes for its age. */
const AGE_FIELD = { op: 'SetAnimal', field: 'job' } as const;
/** A count a condition waits for starts at one: at 0 the counting goals still need one match
 *  (RULES.md section 3 "Amount 0"). */
const FIRST_COUNT = 1;

/** A line of either table and the list it stands in. */
export type SlotLine =
  | { readonly list: 'conditions'; readonly line: TypedGoal }
  | { readonly list: 'actions'; readonly line: TypedResult };

/** A whole number a field takes, from `min` to `max`, shown counted from one where `fromOne`. */
export interface NumberPick {
  readonly kind: 'number';
  readonly min: number;
  readonly max: number;
  readonly fromOne: boolean;
}

/**
 * What a slot of a line takes, which says the picker that opens on it (RULES.md section 4): a seat,
 * with the named form of script player 20 it may hold; a civilization beside a seat or an animal
 * species; a content record; a `[GfxHouse]` record with its level; a landscape graphic and its size;
 * a number, a distance in hexes or a time; a place or a group of a kind; another thing of the map by
 * id; a word of the game's (an attitude, behaviour or chest traits, a tint, a sound, an info line).
 */
export type SlotPick =
  | { readonly kind: 'seat'; readonly form: 'wild' | 'every' | null }
  | { readonly kind: 'tribe' | 'species' | 'age' | 'house' | 'landscape' | 'size' | 'range' | 'time' }
  | { readonly kind: 'content'; readonly content: 'job' | 'vehicleType' | 'good' | 'houseType' }
  | NumberPick
  | { readonly kind: 'place'; readonly place: PlaceKind; readonly wholeMap: boolean }
  | { readonly kind: 'group'; readonly group: GroupKind; readonly keep: boolean }
  | { readonly kind: 'rule' | 'text' | 'page' | 'tribute' | 'signal' | 'stance' }
  | { readonly kind: 'traits' | 'animalTraits' | 'chests' | 'tint' | 'sound' | 'infoLine' }
  | { readonly kind: 'map'; readonly separate: boolean };

const fieldsOf = ({ list, line }: SlotLine): readonly LineField[] =>
  list === 'conditions' ? GOAL_FIELDS[line.op] : RESULT_FIELDS[line.op];
const rowOf = ({ list, line }: SlotLine): RowView =>
  list === 'conditions' ? goalRow(line.op) : resultRow(line.op);

const number = (min: number, max: number, fromOne = false): NumberPick => ({
  kind: 'number',
  min,
  max,
  fromOne,
});

function integerPick(name: string, slot: SlotLine, row: RowView): SlotPick {
  switch (name) {
    case 'sound':
      return { kind: 'sound' };
    case 'tint':
      return { kind: 'tint' };
    case 'chestKinds':
      return { kind: 'chests' };
    case 'level':
      if (row.sizes?.includes(name) === true) return { kind: 'size' };
      return number(0, INT32_MAX, row.fromOne?.includes(name) === true);
    case 'amount':
      return number(slot.list === 'conditions' ? FIRST_COUNT : 0, INT32_MAX);
    default:
      return number(0, INT32_MAX);
  }
}

/** What field `name` of `slot` takes. Throws for a field the line has not, or a flag, which the
 *  sentence reads in its words rather than as a slot. */
export function slotPick(slot: SlotLine, name: string): SlotPick {
  const field = fieldsOf(slot).find((each) => each.name === name);
  if (field === undefined) throw new Error(`rules: ${slot.line.op} has no field ${name}`);
  const row = rowOf(slot);
  switch (field.value) {
    case 'seat':
      return { kind: 'seat', form: null };
    case 'wildSeat':
      return { kind: 'seat', form: 'wild' };
    case 'everySeat':
      return { kind: 'seat', form: 'every' };
    case 'tribe':
      return { kind: row.optional?.[name] === SEAT_TRIBE ? 'tribe' : 'species' };
    case 'job':
      return slot.line.op === AGE_FIELD.op && name === AGE_FIELD.field
        ? { kind: 'age' }
        : { kind: 'content', content: 'job' };
    case 'vehicleType':
    case 'good':
    case 'houseType':
      return { kind: 'content', content: field.value };
    case 'house':
      return { kind: 'house' };
    case 'landscape':
      return { kind: 'landscape' };
    case 'point':
    case 'area':
    case 'square':
      return { kind: 'place', place: field.value, wholeMap: false };
    case 'areaOrWholeMap':
      return { kind: 'place', place: 'area', wholeMap: true };
    case 'range':
      return { kind: 'range' };
    case 'seconds':
      return { kind: 'time' };
    case 'people':
    case 'peopleOrKeep':
      return { kind: 'group', group: 'people', keep: field.value === 'peopleOrKeep' };
    case 'vehicles':
    case 'buildings':
    case 'animals':
      return { kind: 'group', group: field.value, keep: false };
    case 'rule':
    case 'text':
    case 'page':
    case 'tribute':
    case 'signal':
    case 'stance':
      return { kind: field.value };
    case 'map':
      return { kind: 'map', separate: false };
    case 'separateMap':
      return { kind: 'map', separate: true };
    case 'mask':
      return { kind: row.animalMasks?.includes(name) === true ? 'animalTraits' : 'traits' };
    case 'marker':
      return number(0, MISSION_GUI_MARKERS - 1);
    case 'bit':
      return number(0, MASK_BITS - 1);
    case 'infoLine':
      return { kind: 'infoLine' };
    case 'integer':
      return integerPick(name, slot, row);
    case 'flag':
      throw new Error(`rules: ${slot.line.op} reads its flag ${name} in its words`);
  }
}

/** The names a slot edit reads: the tribe a seat plays. */
export type SeatTribes = Pick<SentenceNames, 'seatTribe'>;

/** The field the seat stands in whose own tribe a tribe field beside it takes. */
const SEAT_FIELD = 'player';

/** The field of a tribe that stands beside the seat. */
const TRIBE_FIELD = 'tribe';

/** Whether the tribe beside the seat of `slot` is left out: unfilled while the seat is, or the seat's
 *  own. */
function tribeAtRest(slot: SlotLine, names: SeatTribes): boolean {
  if (rowOf(slot).optional?.[TRIBE_FIELD] !== SEAT_TRIBE) return false;
  const tribe = storedIn(slot.line, TRIBE_FIELD);
  const seat = storedIn(slot.line, SEAT_FIELD);
  return tribe === null || (typeof seat === 'number' && names.seatTribe(seat) === tribe);
}

/**
 * `slot` with its line's fields holding `values`. A tribe beside the seat that was left out stays so
 * when another seat is picked: it takes the new seat's tribe (FORMAT.md "Typed lines" stores it null
 * only while the seat is unfilled).
 */
export function filledSlot<Slot extends SlotLine>(
  slot: Slot,
  values: Readonly<Record<string, unknown>>,
  names: SeatTribes,
): Slot {
  const filled: Readonly<Record<string, unknown>> = { ...slot.line, ...values };
  const seat = values[SEAT_FIELD];
  const follows = typeof seat === 'number' && !(TRIBE_FIELD in values) && tribeAtRest(slot, names);
  const tribe = follows ? names.seatTribe(seat) : undefined;
  const line = tribe === undefined ? filled : { ...filled, [TRIBE_FIELD]: tribe };
  // Only the line's own fields change, so it stays a line of its opcode in its list.
  return { ...slot, line } as Slot;
}

/**
 * `slot` with optional part `name` left out again: holding its neutral value (FORMAT.md "Typed
 * lines"), a tribe beside a seat that seat's own tribe, or null while the seat is unfilled. Throws for
 * a field no optional part of the line holds.
 */
export function restingSlot<Slot extends SlotLine>(slot: Slot, name: string, names: SeatTribes): Slot {
  const neutral = rowOf(slot).optional?.[name];
  if (neutral === undefined) throw new Error(`rules: ${slot.line.op} has no optional ${name}`);
  if (neutral !== SEAT_TRIBE) return filledSlot(slot, { [name]: neutral }, names);
  const seat = storedIn(slot.line, SEAT_FIELD);
  const tribe = typeof seat === 'number' ? (names.seatTribe(seat) ?? null) : null;
  return filledSlot(slot, { [name]: tribe }, names);
}

/**
 * What a text slot holds once the author typed `typed` in `language`, its ends trimmed: the text it
 * names already, rewritten, or a new one, with the records that write it; an emptied slot names none,
 * and its text stays for the Texts stage. No record changes where the text reads so already.
 */
export function slotText(
  strings: StringsDocument,
  named: TextId | null,
  language: Language,
  typed: string,
): { readonly records: ReadonlyMap<TextId, RecordChange>; readonly text: TextId | null } {
  if (typed.trim() === '') return { records: new Map(), text: null };
  const id = named ?? newTextId(strings);
  return { records: writeRecord(strings, id, language, typed), text: id };
}
