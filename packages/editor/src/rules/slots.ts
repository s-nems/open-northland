import { MISSION_GUI_MARKERS, MISSION_INFO_LINES, VERTEX_PALETTE_ENTRIES } from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  INT32_MAX,
  LANDSCAPE_SIZE_MAX,
  type LineField,
  type LineWeather,
  RESULT_FIELDS,
  Stance,
  storedIn,
  UINT32_MAX,
  WEATHER_DENSITY_MAX,
  WEATHER_DENSITY_STEP,
} from '@open-northland/data/map-format';
import { NO_TINT } from '../terrain/tint-stroke.js';
import { SEAT_TRIBE } from './catalogue.js';
import type { Bounds } from './modules/module.js';
import { COUNT_FIELD, countedPeople, isPeopleLine, PEOPLE_COUNT, peopleCount } from './script/people.js';
import type { GroupKind, PlaceKind } from './script/things.js';
import { goalRow, type RowView, resultRow } from './sentences/line.js';
import type { SentenceNames } from './sentences/values.js';

/** The ranges a line's own distance field offers, in hexes. An editor design value: a place's size
 *  takes the game's whole range instead. */
export const RANGE_MAX = 2047;
/** The vertex colour table's entries a tint names, {@link NO_TINT} taking the tint off. */
const TINT = { min: NO_TINT, max: VERTEX_PALETTE_ENTRIES - 1 } as const;
/** The bits of a mask a field names one of. */
const MASK_BITS = 32;
/** The job an animal of `spawnAnimal` takes for its age. */
const AGE_FIELD = { kind: 'spawnAnimal', field: 'age' } as const;
/** The good `equipPeople` gives, which a slot of a person's equipment takes. */
const EQUIP_FIELD = { kind: 'equipPeople', field: 'good' } as const;
/** The least a count that must be at least one, and a limit, hold. */
const FIRST_COUNT = 1;

/** The values a sentence reads in its words instead of showing a slot, each one of two a flip switches
 *  between: a flag, and the kind of weather. */
export const readInWords = (field: LineField): boolean => field.value === 'flag' || field.value === 'weather';

/** What a field read in words holds once flipped from `stored`; an unfilled one reads as its first
 *  value does, a flag on and a weather rain. */
export function flippedValue(field: LineField, stored: unknown): boolean | LineWeather {
  if (field.value === 'weather') return stored === 'snow' ? 'rain' : 'snow';
  return stored === false;
}

/** A line of either table and the list it stands in. */
export type SlotLine =
  | { readonly list: 'conditions'; readonly line: ConditionLine }
  | { readonly list: 'actions'; readonly line: ActionLine };

/** How one seat stands towards another. */
type Attitude = (typeof Stance.options)[number];

/** A whole number a field takes, shown counted from one where `fromOne`. */
interface NumberPick extends Bounds {
  readonly kind: 'number';
  readonly fromOne: boolean;
}

/**
 * What a slot of a line takes, which says the picker that opens on it: a seat,
 * with the named form of script player 20 it may hold; a civilization beside a seat or an animal
 * species; a content record, or a good a slot of a person's equipment takes; a `[GfxHouse]` record
 * with its level; a landscape graphic; a number, a size, a distance in hexes, a time, a tint or a sound id within its bounds; a limit, which
 * also takes `all`; a weather density, stored in steps of `step` and typed as their count; a place of a kind, or the named form its field takes in a place's stead; a group of
 * a kind, with the named form that stands for no group (`none` where the line gives a group,
 * `untagged` where it picks by one); another thing of the map by id; an attitude of `stances`;
 * behaviour or chest traits; an info line of `lines`; a sub-map or a separate map's two numbers.
 */
export type SlotPick =
  | { readonly kind: 'seat'; readonly form: 'wild' | 'every' | null }
  | { readonly kind: 'tribe' | 'species' | 'age' | 'house' | 'landscape' }
  | { readonly kind: 'content'; readonly content: 'job' | 'vehicleType' | 'good' | 'equipment' | 'houseType' }
  | NumberPick
  | (Bounds & { readonly kind: 'size' | 'range' | 'time' | 'tint' | 'sound' | 'limit' })
  | (Bounds & { readonly kind: 'density'; readonly step: number })
  | { readonly kind: 'place'; readonly place: PlaceKind; readonly named: 'wholeMap' | 'clear' | null }
  | {
      readonly kind: 'group';
      readonly group: GroupKind;
      readonly keep: boolean;
      readonly noGroup: 'none' | 'untagged';
    }
  | { readonly kind: 'rule' | 'text' | 'page' | 'tribute' | 'signal' }
  | { readonly kind: 'stance'; readonly stances: readonly Attitude[] }
  | { readonly kind: 'traits' | 'chests' }
  | { readonly kind: 'infoLine'; readonly lines: number }
  | (Bounds & { readonly kind: 'map'; readonly separate: boolean });

const fieldsOf = ({ list, line }: SlotLine): readonly LineField[] =>
  list === 'conditions' ? GOAL_FIELDS[line.kind] : RESULT_FIELDS[line.kind];
const rowOf = ({ list, line }: SlotLine): RowView =>
  list === 'conditions' ? goalRow(line.kind) : resultRow(line.kind);

const number = (min: number, max: number, fromOne = false): NumberPick => ({
  kind: 'number',
  min,
  max,
  fromOne,
});

/** A typed value of `kind` from 0 to the largest number a field holds. */
const upTo = <Kind extends 'time' | 'sound'>(kind: Kind) => ({ kind, min: 0, max: INT32_MAX });

/** The masks that name chest kinds; every other mask names behaviour. */
const CHESTS_FIELD = 'chestContents';

/** What a count field takes: a sound or a tint by its row of the game's table, else a number, which a
 *  condition waits for from one. */
function countPick(name: string, slot: SlotLine, row: RowView): SlotPick {
  switch (name) {
    case 'sound':
      return upTo('sound');
    case 'tint':
      return { kind: 'tint', ...TINT };
    case 'amount':
    case 'count':
      // A condition asked for none holds at once, which no author means.
      return number(slot.list === 'conditions' ? FIRST_COUNT : 0, INT32_MAX);
    default:
      return number(0, INT32_MAX, row.fromOne?.includes(name) === true);
  }
}

const GROUP_PICKS = {
  people: { group: 'people', keep: false, noGroup: 'untagged' },
  vehicles: { group: 'vehicles', keep: false, noGroup: 'untagged' },
  buildings: { group: 'buildings', keep: false, noGroup: 'untagged' },
  animals: { group: 'animals', keep: false, noGroup: 'untagged' },
  newPeople: { group: 'people', keep: false, noGroup: 'none' },
  newPeopleOrKeep: { group: 'people', keep: true, noGroup: 'none' },
  newVehicles: { group: 'vehicles', keep: false, noGroup: 'none' },
  newBuildings: { group: 'buildings', keep: false, noGroup: 'none' },
  newAnimals: { group: 'animals', keep: false, noGroup: 'none' },
} as const;

/** What field `name` of `slot` holds; a line that gives one person holds a count of one. */
export function slotValue(slot: SlotLine, name: string): unknown {
  if (name === COUNT_FIELD && isPeopleLine(slot.line)) return peopleCount(slot.line);
  return storedIn(slot.line, name);
}

/** What field `name` of `slot` takes. Throws for a field the line has not, or a flag, which the
 *  sentence reads in its words rather than as a slot. A line that gives people takes a count from one
 *  to the most one line places, one person's line too. */
export function slotPick(slot: SlotLine, name: string): SlotPick {
  if (name === COUNT_FIELD && isPeopleLine(slot.line)) return number(PEOPLE_COUNT.min, PEOPLE_COUNT.max);
  const field = fieldsOf(slot).find((each) => each.name === name);
  if (field === undefined) throw new Error(`rules: ${slot.line.kind} has no field ${name}`);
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
      return slot.line.kind === AGE_FIELD.kind && name === AGE_FIELD.field
        ? { kind: 'age' }
        : { kind: 'content', content: 'job' };
    case 'good':
      return slot.line.kind === EQUIP_FIELD.kind && name === EQUIP_FIELD.field
        ? { kind: 'content', content: 'equipment' }
        : { kind: 'content', content: 'good' };
    case 'vehicleType':
    case 'houseType':
      return { kind: 'content', content: field.value };
    case 'house':
      return { kind: 'house' };
    case 'landscape':
      return { kind: 'landscape' };
    case 'point':
    case 'area':
    case 'square':
      return { kind: 'place', place: field.value, named: null };
    case 'pointOrClear':
      return { kind: 'place', place: 'point', named: 'clear' };
    case 'areaOrWholeMap':
      return { kind: 'place', place: 'area', named: 'wholeMap' };
    case 'range':
      return { kind: 'range', min: 0, max: RANGE_MAX };
    case 'seconds':
      return upTo('time');
    case 'people':
    case 'vehicles':
    case 'buildings':
    case 'animals':
    case 'newPeople':
    case 'newPeopleOrKeep':
    case 'newVehicles':
    case 'newBuildings':
    case 'newAnimals':
      return { kind: 'group', ...GROUP_PICKS[field.value] };
    case 'rule':
    case 'text':
    case 'page':
    case 'tribute':
    case 'signal':
      return { kind: field.value };
    case 'stance':
      return { kind: 'stance', stances: Stance.options };
    case 'map':
    case 'separateMap':
      return { kind: 'map', separate: field.value === 'separateMap', min: 0, max: INT32_MAX };
    case 'mask':
      if (name === CHESTS_FIELD) return { kind: 'chests' };
      // An animal's mask has no named bit, so it is typed as one number.
      return row.animalMasks?.includes(name) === true ? number(0, UINT32_MAX) : { kind: 'traits' };
    case 'marker':
      return number(0, MISSION_GUI_MARKERS - 1);
    case 'bit':
      return number(0, MASK_BITS - 1);
    case 'infoLine':
      return { kind: 'infoLine', lines: MISSION_INFO_LINES };
    case 'integer':
      return number(0, INT32_MAX);
    case 'count':
      return countPick(name, slot, row);
    case 'atLeastOne':
      return number(FIRST_COUNT, INT32_MAX);
    case 'limit':
      return { kind: 'limit', min: FIRST_COUNT, max: INT32_MAX };
    case 'density':
      return { kind: 'density', min: 0, max: WEATHER_DENSITY_MAX, step: WEATHER_DENSITY_STEP };
    case 'landscapeSize':
      return { kind: 'size', min: 0, max: LANDSCAPE_SIZE_MAX };
    case 'flag':
    case 'weather':
      throw new Error(`rules: ${slot.line.kind} reads its ${field.value} ${name} in its words`);
  }
}

/** The names a slot edit reads: the tribe a seat plays. */
export type SeatTribes = Pick<SentenceNames, 'seatTribe'>;

/** The field the seat stands in whose own tribe a tribe field beside it takes. */
const SEAT_FIELD = 'seat';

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
 * when another seat is picked: it takes the new seat's tribe (MAP-FORMAT.md "Typed lines" stores it null
 * only while the seat is unfilled). A new count of a line that gives people switches it between one
 * person's line and the counted one (`countedPeople`).
 */
export function filledSlot<Slot extends SlotLine>(
  slot: Slot,
  values: Readonly<Record<string, unknown>>,
  names: SeatTribes,
): Slot {
  const { [COUNT_FIELD]: count, ...rest } = values;
  const counted =
    typeof count === 'number' && isPeopleLine(slot.line) ? countedPeople(slot.line, count) : undefined;
  const filled: Readonly<Record<string, unknown>> =
    counted === undefined ? { ...slot.line, ...values } : { ...counted, ...rest };
  const seat = values[SEAT_FIELD];
  const follows = typeof seat === 'number' && !(TRIBE_FIELD in values) && tribeAtRest(slot, names);
  const tribe = follows ? names.seatTribe(seat) : undefined;
  const line = tribe === undefined ? filled : { ...filled, [TRIBE_FIELD]: tribe };
  // Only fields of the line's own opcode change, or a count gives a line that gives people the other of
  // the two opcodes: it stays a line of its list, which a slot line types over the list's whole table.
  return { ...slot, line } as Slot;
}

/** `slot` with field `name`, one its words read, flipped. Throws for any other field. */
export function flippedSlot<Slot extends SlotLine>(slot: Slot, name: string, names: SeatTribes): Slot {
  const field = fieldsOf(slot).find((each) => each.name === name);
  if (field === undefined || !readInWords(field))
    throw new Error(`rules: ${slot.line.kind} reads no ${name} in its words`);
  return filledSlot(slot, { [name]: flippedValue(field, storedIn(slot.line, field)) }, names);
}

/**
 * `slot` with optional part `name` left out again: holding its neutral value (MAP-FORMAT.md "Typed
 * lines"), a tribe beside a seat that seat's own tribe, or null while the seat is unfilled. Throws for
 * a field no optional part of the line holds.
 */
export function restingSlot<Slot extends SlotLine>(slot: Slot, name: string, names: SeatTribes): Slot {
  const neutral = rowOf(slot).optional?.[name];
  if (neutral === undefined) throw new Error(`rules: ${slot.line.kind} has no optional ${name}`);
  if (neutral !== SEAT_TRIBE) return filledSlot(slot, { [name]: neutral }, names);
  const seat = storedIn(slot.line, SEAT_FIELD);
  const tribe = typeof seat === 'number' ? (names.seatTribe(seat) ?? null) : null;
  return filledSlot(slot, { [name]: tribe }, names);
}
