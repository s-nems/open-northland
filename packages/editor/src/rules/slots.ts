import {
  CAMPAIGN_FILM_SLOTS,
  FIGHT_EXPERIENCE_FULL,
  FULL_DARKNESS_PCT,
  HOUSE_LANDSCAPE_OVERLAY_SLOTS,
  INT32_MAX,
  INT32_MIN,
  MISSION_GUI_MARKERS,
  MISSION_INFO_LINES,
  PLACED_HITPOINTS_MAX,
  PLACED_HITPOINTS_MIN,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
  Stance,
} from '@open-northland/data';
import {
  type ActionLine,
  CHANCE_MAX_PCT,
  type ConditionLine,
  FISH_PER_LINE_MAX,
  fieldOf,
  GOAL_FIELDS,
  HEALTH_SHARE_MAX_PCT,
  HITPOINT_PERCENT_MIN,
  HITPOINT_QUANTITIES,
  ignoredFields,
  LANDSCAPE_SIZE_MAX,
  LINE_CHOICES,
  LINE_TARGETS,
  LINE_VALUES,
  type LineField,
  MASK_BITS,
  NUMBER_SOURCE_FIELDS,
  type NumberSource,
  type NumberSourceKind,
  numberSourceOf,
  RESULT_FIELDS,
  type ScriptDocument,
  SHARE_WHOLE_PCT,
  storedIn,
  WEATHER_DENSITY_MAX,
  WEATHER_DENSITY_STEP,
  withFields,
} from '@open-northland/map-format';
import {
  type ActionKind,
  type ConditionKind,
  familyOf,
  SEAT_FIELD,
  SEAT_TRIBE,
  TRIBE_FIELD,
} from './catalogue.js';
import { type LinePeople, ofOwnSeat, shownSlot, shownValue } from './figure-slots.js';
import { goalRow, type RowView, resultRow } from './rows.js';
import { blankGoal, blankResult } from './script/blank.js';
import { COUNT_FIELD, isPeopleLine, PEOPLE_COUNT } from './script/people.js';
import type { GroupKind, PlaceKind } from './script/things.js';

/** The ranges a line's own distance field offers, in hexes. An editor design value: a place's size
 *  takes the game's whole range instead. */
export const RANGE_MAX = 2047;
/** The good `equipPeople` gives and `peopleCarryEquipment` asks for, which a slot of a person's
 *  equipment takes. */
const EQUIP_KINDS: ReadonlySet<string> = new Set(['equipPeople', 'peopleCarryEquipment']);
const EQUIP_FIELD = 'good';
/** The line whose goods are both weapons: the one it replaces and the one it gives. */
const REARMING_KIND = 'replacePeopleWeapon';
/** The time an info line counts down from, which runs for at least a second. */
const COUNTDOWN_FIELD = { kind: 'showInfoCountdown', field: 'seconds' } as const;
/** How long a timed reveal shows its ground or a camera hold lasts, which is at least a second: a hold
 *  for good leaves its optional part out. */
const DURATION_KINDS: ReadonlySet<string> = new Set(['revealAreaFor', 'fixCamera'] satisfies ActionKind[]);
/** The graphic `placeChest` lays, which a slot of the closed chests takes. */
const CHEST_FIELD = { kind: 'placeChest', field: 'object' } as const;
/** The least a count that must be at least one, and a limit, hold. */
const FIRST_COUNT = 1;

/** The closed values a field chooses among, in order; undefined for any other field. */
const choicesOf = (field: LineField): readonly string[] | undefined =>
  (LINE_CHOICES as Readonly<Partial<Record<string, readonly string[]>>>)[field.value];

/** The set, variant and stage of a building a line stands, which its house type's slot picks with the
 *  type and no slot of their own shows. */
export const isBuildingPart = (field: LineField): boolean =>
  field.value === 'buildingSet' || field.value === 'buildingVariant' || field.value === 'buildingStage';

/** Whether a sentence reads a field in its words instead of showing a slot: a flag, or a closed
 *  choice, whose catalogue row reads each value. */
export const readInWords = (field: LineField): boolean =>
  field.value === 'flag' || choicesOf(field) !== undefined;

/** Whether a field read in words is one of two values a flip switches between: a flag, or a choice of
 *  two. A choice of more opens a list of the sentences its values read. */
export const flipsInWords = (field: LineField): boolean =>
  field.value === 'flag' || choicesOf(field)?.length === 2;

/** What a field a flip switches holds once flipped from `stored`; an unfilled one reads as its first
 *  value does, a flag on. */
function flippedValue(field: LineField, stored: unknown): unknown {
  const [first, second] = choicesOf(field) ?? [];
  if (first === undefined) return stored === false;
  return stored === second ? first : second;
}

/** A line of either table and the list it stands in. */
export type SlotLine =
  | { readonly list: 'conditions'; readonly line: ConditionLine }
  | { readonly list: 'actions'; readonly line: ActionLine };

/** How one seat stands towards another. */
type Attitude = (typeof Stance.options)[number];

/** The least and the most a number may hold. */
export interface Bounds {
  readonly min: number;
  readonly max: number;
}

/** A whole number a field takes, shown counted from one where `fromOne`. */
interface NumberPick extends Bounds {
  readonly kind: 'number';
  readonly fromOne: boolean;
  /** Whether the field may read its number from the map instead ({@link startedSource}). */
  readonly sourced?: true;
}

/** What a slot of a line takes, which says the picker that opens on it. */
export type SlotPick =
  // A seat, with the named form of script player 20 it may hold, or whose units a line counts: a seat,
  // its reader's own or its reader's enemies'.
  | { readonly kind: 'seat'; readonly form: 'wild' | 'every' | 'counted' | null }
  // `landscape` takes an object but a closed chest, `chest` a closed chest, `chestType` its contents.
  | {
      readonly kind:
        | 'tribe'
        | 'age'
        | 'sound'
        | 'music'
        | 'mapFilm'
        | 'uiControl'
        | 'effect'
        | 'house'
        | 'landscape'
        | 'chest'
        | 'chestType';
    }
  // An animal species, and for a shapeshift also a monster species and the person's own form.
  | { readonly kind: 'species'; readonly monsters?: true; readonly ownForm?: true }
  // Who a line makes or names: a figure of any people or a monster, or an identity of the seat's people.
  | { readonly kind: 'figure' | 'identity' }
  | {
      readonly kind: 'content';
      readonly content: 'vehicleType' | 'good' | 'equipment' | 'weapon' | 'houseType';
    }
  | NumberPick
  // A limit also takes `all`, a sight `normal`.
  // A countdown is a time that runs for some.
  | (Bounds & {
      readonly kind: 'size' | 'range' | 'time' | 'countdown' | 'duration' | 'limit' | 'sight';
    })
  // A tint colour, the neutral one taking the tint off.
  | { readonly kind: 'tint' }
  // A weather density, stored in steps of `step` and typed as their count.
  | (Bounds & { readonly kind: 'density'; readonly step: number })
  | {
      readonly kind: 'place';
      /** The kinds of place the slot takes. */
      readonly places: readonly PlaceKind[];
      /** Which places the slot refuses: one that may not be moved, as it follows a group or a computer plan
       *  names it, or any that moves. */
      readonly refuses?: 'fixed' | 'moving';
      readonly named: 'wholeMap' | 'clear' | 'anywhere' | 'everywhere' | null;
    }
  // A closed choice of more than two values in field `field`, each entry the sentence its value reads.
  | { readonly kind: 'reading'; readonly field: string; readonly values: readonly string[] }
  | {
      readonly kind: 'group';
      /** The kinds of group the slot takes: its one, or each of a field of several. */
      readonly groups: readonly GroupKind[];
      readonly keep: boolean;
      /** `none` where the line gives a group or spares one, which then gives or spares none. */
      readonly noGroup: 'none' | null;
      /** Whether the slot takes the untagged group of each of its kinds: a line that reads a group. */
      readonly untagged: boolean;
    }
  | { readonly kind: 'rule' | 'text' | 'page' | 'tribute' | 'button' | 'question' | 'signal' | 'counter' }
  // An answer of the question the line names, by its place among the question's answers.
  | { readonly kind: 'questionAnswer' }
  // Several rules, each once.
  | { readonly kind: 'rules' }
  // The look a person is dressed in: palette recipes, none his own.
  | { readonly kind: 'clothing' }
  | { readonly kind: 'stance'; readonly stances: readonly Attitude[] }
  | { readonly kind: 'traits' | 'animalTraits' | 'chests' }
  | (Bounds & { readonly kind: 'buildingTrait' })
  | { readonly kind: 'infoLine'; readonly lines: number }
  | (Bounds & { readonly kind: 'map'; readonly separate: boolean });

/** The stored fields of `slot`'s line, by its list's table. */
export const fieldsOf = ({ list, line }: SlotLine): readonly LineField[] =>
  list === 'conditions' ? GOAL_FIELDS[line.kind] : RESULT_FIELDS[line.kind];
const rowOf = ({ list, line }: SlotLine): RowView =>
  list === 'conditions' ? goalRow(line.kind) : resultRow(line.kind);

const number = (min: number, max: number, fromOne = false): NumberPick => ({
  kind: 'number',
  min,
  max,
  fromOne,
});

/** A number its field may also read from the map. */
const sourced = (min: number, max: number): NumberPick => ({ ...number(min, max), sourced: true });

/** What a count field takes: a number, which a condition waits for from one. */
function countPick(name: string, slot: SlotLine, row: RowView): SlotPick {
  switch (name) {
    case 'amount':
    case 'count':
      // A condition asked for none holds at once, which no author means.
      return number(slot.list === 'conditions' ? FIRST_COUNT : 0, INT32_MAX);
    default:
      return number(0, INT32_MAX, row.fromOne?.includes(name) === true);
  }
}

const GROUP_PICKS = {
  people: { groups: ['people'], keep: false, noGroup: null, untagged: true },
  vehicles: { groups: ['vehicles'], keep: false, noGroup: null, untagged: true },
  buildings: { groups: ['buildings'], keep: false, noGroup: null, untagged: true },
  animals: { groups: ['animals'], keep: false, noGroup: null, untagged: true },
  newPeople: { groups: ['people'], keep: false, noGroup: 'none', untagged: false },
  newPeopleOrKeep: { groups: ['people'], keep: true, noGroup: 'none', untagged: false },
  newVehicles: { groups: ['vehicles'], keep: false, noGroup: 'none', untagged: false },
  newVehiclesOrKeep: { groups: ['vehicles'], keep: true, noGroup: 'none', untagged: false },
  newBuildings: { groups: ['buildings'], keep: false, noGroup: 'none', untagged: false },
  newBuildingsOrKeep: { groups: ['buildings'], keep: true, noGroup: 'none', untagged: false },
  newAnimals: { groups: ['animals'], keep: false, noGroup: 'none', untagged: false },
  buildingsOrNone: { groups: ['buildings'], keep: false, noGroup: 'none', untagged: true },
} as const;

/** The unit a hit point line counts in, and the value that counts in percent of each target's pool. */
const HITPOINT_UNIT = 'hitpointUnit';
const PERCENT = 'percent';

/** Whether field `name` of `slot` is the hit points its line counts in percent. */
function countsPercent(slot: SlotLine, name: string): boolean {
  if (HITPOINT_QUANTITIES[slot.line.kind] !== name) return false;
  const unit = fieldsOf(slot).find((field) => field.value === HITPOINT_UNIT);
  return unit !== undefined && storedIn(slot.line, unit.name) === PERCENT;
}

/** The number the line of `slot` holds in its field of kind `value`, the other end of a random time's
 *  span, which bounds this one; undefined while unfilled or absent. */
function spanValue(slot: SlotLine, value: 'seconds' | 'minSeconds'): number | undefined {
  const field = fieldsOf(slot).find((each) => each.value === value);
  const stored = field === undefined ? undefined : storedIn(slot.line, field.name);
  return typeof stored === 'number' ? stored : undefined;
}

/** What slot `name` of `slot` holds; an optional tribe beside the seat that names none the seat's. */
export function slotValue(slot: SlotLine, name: string, names: LinePeople): unknown {
  const shown = shownSlot(fieldsOf(slot), name);
  return shown === undefined ? storedIn(slot.line, name) : shownValue(slot.line, shown, names);
}

/** What field `name` of `slot` takes. Throws for a field the line has not, or one a flip switches,
 *  which the sentence reads in its words rather than as a slot. A line that gives people takes a count
 *  from one to the most one line places. */
export function slotPick(slot: SlotLine, name: string): SlotPick {
  if (name === COUNT_FIELD && isPeopleLine(slot.line)) return sourced(PEOPLE_COUNT.min, PEOPLE_COUNT.max);
  if (countsPercent(slot, name)) return number(HITPOINT_PERCENT_MIN, HEALTH_SHARE_MAX_PCT);
  const field = fieldOf(slot.line, name);
  if (field === undefined) throw new Error(`rules: ${slot.line.kind} has no field ${name}`);
  const row = rowOf(slot);
  switch (field.value) {
    case 'seat':
      return { kind: 'seat', form: null };
    case 'wildSeat':
      return { kind: 'seat', form: 'wild' };
    case 'everySeat':
      return { kind: 'seat', form: 'every' };
    case 'countedSeat':
      return { kind: 'seat', form: 'counted' };
    case 'tribe':
      if (row.optional?.[name] === SEAT_TRIBE) return { kind: 'tribe' };
      return { kind: 'species' };
    case 'speciesForm':
      return { kind: 'species', monsters: true, ownForm: true };
    case 'animalAge':
      return { kind: 'age' };
    case 'sound':
    case 'music':
    case 'mapFilm':
    case 'uiControl':
    case 'effect':
      return { kind: field.value };
    case 'figure':
    case 'identity':
      return { kind: field.value };
    case 'good':
      if (slot.line.kind === REARMING_KIND) return { kind: 'content', content: 'weapon' };
      return EQUIP_KINDS.has(slot.line.kind) && name === EQUIP_FIELD
        ? { kind: 'content', content: 'equipment' }
        : { kind: 'content', content: 'good' };
    case 'vehicleType':
    case 'houseType':
      return { kind: 'content', content: field.value };
    case 'building':
    case 'buildingSet':
    case 'buildingVariant':
    case 'buildingStage':
      return { kind: 'house' };
    case 'landscape':
      return {
        kind: slot.line.kind === CHEST_FIELD.kind && name === CHEST_FIELD.field ? 'chest' : 'landscape',
      };
    case 'chestType':
      return { kind: 'chestType' };
    case 'point':
    case 'area':
    case 'square':
    case 'route':
      return { kind: 'place', places: [field.value], named: null };
    case 'pointOrRoute':
      return { kind: 'place', places: ['point', 'route'], named: null };
    case 'movedPlace':
      return { kind: 'place', places: ['point', 'area'], named: null, refuses: 'fixed' };
    case 'pointOrClear':
      return { kind: 'place', places: ['point'], named: 'clear' };
    case 'pointOrAnywhere':
      return { kind: 'place', places: ['point'], named: 'anywhere' };
    case 'pointOrEverywhere':
      return { kind: 'place', places: ['point'], named: 'everywhere' };
    case 'areaOrWholeMap':
      return { kind: 'place', places: ['area'], named: 'wholeMap' };
    case 'range':
      return { kind: 'range', min: 0, max: RANGE_MAX };
    case 'seconds':
      if (slot.line.kind === COUNTDOWN_FIELD.kind && name === COUNTDOWN_FIELD.field)
        return { kind: 'countdown', min: FIRST_COUNT, max: INT32_MAX };
      if (DURATION_KINDS.has(slot.line.kind)) return { kind: 'duration', min: FIRST_COUNT, max: INT32_MAX };
      return { kind: 'time', min: spanValue(slot, 'minSeconds') ?? 0, max: INT32_MAX };
    case 'minSeconds': {
      // No fewest seconds is the original's draw, which the sentence leaves out: a time of no seconds
      // offers only that.
      const most = spanValue(slot, 'seconds') ?? INT32_MAX;
      return { kind: 'time', min: Math.min(FIRST_COUNT, most), max: most };
    }
    case 'people':
    case 'vehicles':
    case 'buildings':
    case 'animals':
    case 'newPeople':
    case 'newPeopleOrKeep':
    case 'newVehicles':
    case 'newVehiclesOrKeep':
    case 'newBuildings':
    case 'newBuildingsOrKeep':
    case 'newAnimals':
    case 'buildingsOrNone':
      return { kind: 'group', ...GROUP_PICKS[field.value] };
    case 'group':
      return { kind: 'group', groups: field.groups ?? [], keep: false, noGroup: null, untagged: true };
    case 'namedGroup':
      return { kind: 'group', groups: field.groups ?? [], keep: false, noGroup: null, untagged: false };
    case 'textOrNone':
      return { kind: 'text' };
    case 'rule':
    case 'text':
    case 'page':
    case 'tribute':
    case 'button':
    case 'question':
    case 'signal':
    case 'counter':
    case 'rules':
    case 'questionAnswer':
      return { kind: field.value };
    case 'counterValue':
      return sourced(INT32_MIN, INT32_MAX);
    case 'sourcedCount':
      return sourced(0, INT32_MAX);
    case 'chance':
      return number(FIRST_COUNT, CHANCE_MAX_PCT);
    case 'healthShare':
    case 'effectShare':
      return number(FIRST_COUNT, HEALTH_SHARE_MAX_PCT);
    case 'share':
      return number(FIRST_COUNT, SHARE_WHOLE_PCT);
    case 'darkness':
      return number(0, FULL_DARKNESS_PCT);
    case 'fishCount':
      return number(FIRST_COUNT, FISH_PER_LINE_MAX);
    case 'stance':
      return { kind: 'stance', stances: Stance.options };
    case 'map':
    case 'separateMap':
      return { kind: 'map', separate: field.value === 'separateMap', min: 0, max: INT32_MAX };
    case 'palettes':
      return { kind: 'clothing' };
    case 'personTraits':
      return { kind: 'traits' };
    case 'animalTraits':
      return { kind: 'animalTraits' };
    case 'chestContents':
      return { kind: 'chests' };
    case 'marker':
      return number(0, MISSION_GUI_MARKERS - 1);
    case 'film':
      return number(0, CAMPAIGN_FILM_SLOTS - 1);
    case 'overlay':
      return number(0, HOUSE_LANDSCAPE_OVERLAY_SLOTS - 1);
    case 'tint':
      return { kind: 'tint' };
    case 'buildingTrait':
      return { kind: 'buildingTrait', min: 0, max: MASK_BITS - 1 };
    case 'infoLine':
      return { kind: 'infoLine', lines: MISSION_INFO_LINES };
    case 'integer':
      return number(INT32_MIN, INT32_MAX);
    case 'count':
      return countPick(name, slot, row);
    case 'atLeastOne':
      return number(FIRST_COUNT, INT32_MAX);
    case 'limit':
      return { kind: 'limit', min: FIRST_COUNT, max: INT32_MAX };
    case 'sightRange':
      return { kind: 'sight', min: 0, max: RANGE_MAX };
    case 'density':
      return { kind: 'density', min: 0, max: WEATHER_DENSITY_MAX, step: WEATHER_DENSITY_STEP };
    case 'landscapeSize':
      return { kind: 'size', min: 0, max: LANDSCAPE_SIZE_MAX };
    case 'personHitpoints':
      return sourced(PLACED_HITPOINTS_MIN, PLACED_HITPOINTS_MAX);
    case 'personScale':
      return sourced(PLACED_SCALE_MIN_PCT, PLACED_SCALE_MAX_PCT);
    case 'fightPoints':
      return sourced(0, FIGHT_EXPERIENCE_FULL);
    case 'casualtyTally':
    case 'removalObjects':
    case 'counterComparison':
    case 'markerStyle':
    case 'counterOperation':
    case 'routeEnd':
      return { kind: 'reading', field: name, values: LINE_CHOICES[field.value] };
    case 'flag':
    case 'weather':
    case 'casualtySince':
    case 'musicPlay':
    case 'hitpointUnit':
    case 'healthComparison':
    case 'memberQuantifier':
      throw new Error(`rules: ${slot.line.kind} reads its ${field.value} ${name} in its words`);
  }
}

/** What a slot edit reads of the script's seats: the tribe each plays. */
type SeatTribes = Pick<LinePeople, 'seatTribe'>;

/** Whether the tribe a line of `slot` always stores beside its seat is left out: unfilled while the
 *  seat is, or the seat's own. */
function tribeAtRest(slot: SlotLine, names: SeatTribes): boolean {
  if (rowOf(slot).optional?.[TRIBE_FIELD] !== SEAT_TRIBE) return false;
  const stored = fieldsOf(slot).find((field) => field.name === TRIBE_FIELD);
  if (stored === undefined || stored.optional === true) return false;
  const tribe = storedIn(slot.line, TRIBE_FIELD);
  const seat = storedIn(slot.line, SEAT_FIELD);
  return tribe === null || (typeof seat === 'number' && names.seatTribe(seat) === tribe);
}

/** `next` with no answer picked where it names another question than `line` did: an answer is one of
 *  its question's own. */
function ofItsQuestion<Line extends object>(line: Line, next: Line): Line {
  const moved =
    'question' in line && 'question' in next && 'answer' in next && line.question !== next.question;
  return moved ? { ...next, answer: null } : next;
}

/**
 * `slot` with its line's slots holding `values`. A tribe beside the seat that was left out stays so
 * when another seat is picked: one the line always stores takes the new seat's tribe (MAP-FORMAT.md
 * "Typed lines" stores it null only while the seat is unfilled), and a figure or a vehicle's people
 * that names none is of the new seat ({@link ofOwnSeat}).
 */
export function filledSlot<Slot extends SlotLine>(
  slot: Slot,
  values: Readonly<Record<string, unknown>>,
  names: SeatTribes,
): Slot {
  const fields = fieldsOf(slot);
  const filled = withFields(slot.line, values);
  const seat = values[SEAT_FIELD];
  const follows = typeof seat === 'number' && !(TRIBE_FIELD in values) && tribeAtRest(slot, names);
  const tribe = follows ? names.seatTribe(seat) : undefined;
  const stored = tribe === undefined ? filled : { ...filled, [TRIBE_FIELD]: tribe };
  const line = asWritten(slot.list, ofOwnSeat(ofItsQuestion(slot.line, stored), fields, names));
  // Only fields of the line's own kind change: it stays a line of its list, which a slot line types
  // over the list's whole table.
  return { ...slot, line } as Slot;
}

/**
 * A source of `kind` for field `name` of `slot` as a new one of `script` starts: what the source it takes
 * the place of holds under the same names, else the one seat a person plays and the whole map.
 */
export function startedSource(
  slot: SlotLine,
  name: string,
  kind: NumberSourceKind,
  script: ScriptDocument,
): NumberSource {
  const before = numberSourceOf(storedIn(slot.line, name));
  const starts: Readonly<Record<string, unknown>> = { seat: onlyHumanSeat(script), area: 'wholeMap' };
  const values = NUMBER_SOURCE_FIELDS[kind].map((field) => {
    const held = before === undefined ? null : (storedIn(before, field.name) ?? null);
    return [field.name, held ?? starts[field.name] ?? null];
  });
  // Every field of the kind is written, filled or null.
  return { kind, ...Object.fromEntries(values) } as NumberSource;
}

/** The tribe of each seat of `script`, as a slot edit reads it. */
export function seatTribesOf(script: ScriptDocument): SeatTribes {
  return { seatTribe: (seat) => script.seats.find((entry) => entry.seat === seat)?.tribe };
}

/** The seat of `script` a person plays where it is the only one; null where none or several are. */
function onlyHumanSeat(script: ScriptDocument): number | null {
  const humans = script.seats.filter((entry) => entry.control === 'human');
  return humans.length === 1 ? (humans[0]?.seat ?? null) : null;
}

/**
 * `slot` as a new line of `script` starts: an unfilled seat a player may hold takes the one seat a
 * person plays where the map has exactly one, its tribe beside it, unless the line addresses a
 * computer player there; an unfilled count takes one.
 */
export function startedSlot<Slot extends SlotLine>(slot: Slot, script: ScriptDocument): Slot {
  const human = rowOf(slot).computerSeat === true ? null : onlyHumanSeat(script);
  const values: Record<string, unknown> = {};
  for (const field of fieldsOf(slot)) {
    if (readInWords(field) || storedIn(slot.line, field.name) !== null) continue;
    const pick = slotPick(slot, field.name);
    if (field.name === SEAT_FIELD && pick.kind === 'seat' && pick.form !== 'wild' && human !== null)
      values[field.name] = human;
    if (field.name === COUNT_FIELD && pick.kind === 'number') values[field.name] = FIRST_COUNT;
  }
  return filledSlot(slot, values, seatTribesOf(script));
}

/** `slot` with field `name`, one that names no seat and no people, holding `value`: nothing of the line
 *  follows it. */
export function withStoredField<Slot extends SlotLine>(slot: Slot, name: string, value: unknown): Slot {
  // Only a field of the line's own opcode changes, so it stays a line of its list.
  return { ...slot, line: asWritten(slot.list, withFields(slot.line, { [name]: value })) } as Slot;
}

/** `line` of `list` as a document writes it: without an optional field that holds nothing, without a
 *  field that holds its default and without a field its opcode does not read. */
function asWritten(
  list: SlotLine['list'],
  line: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const table: Readonly<Record<string, readonly LineField[] | undefined>> =
    list === 'conditions' ? GOAL_FIELDS : RESULT_FIELDS;
  // The fields are those of a line of the list's table.
  const unread = ignoredFields(line as ConditionLine | ActionLine);
  const left = new Set(
    (table[String(line.kind)] ?? []).flatMap((field) => {
      if (unread.includes(field.name)) return line[field.name] === undefined ? [] : [field.name];
      const value = line[field.name];
      if (field.optional === true) return value === undefined ? [field.name] : [];
      if (!('default' in field)) return [];
      return value === undefined || value === field.default ? [field.name] : [];
    }),
  );
  return left.size === 0
    ? line
    : Object.fromEntries(Object.entries(line).filter(([name]) => !left.has(name)));
}

/** `slot` with field `name`, one a flip switches, flipped, and a number the flip narrowed the bounds
 *  of moved into them, as hit points switched to percent stop at a whole pool. A field flipped to its
 *  default is left out. A flip never changes a seat, so the tribe beside one stays. Throws for any
 *  other field. */
export function flippedSlot<Slot extends SlotLine>(slot: Slot, name: string): Slot {
  const field = fieldsOf(slot).find((each) => each.name === name);
  if (field === undefined || !flipsInWords(field))
    throw new Error(`rules: ${slot.line.kind} flips no ${name} in its words`);
  if (ignoredFields(slot.line).includes(name))
    throw new Error(`rules: this ${slot.line.kind} line does not read ${name}`);
  const flipped = withValues(slot, { [name]: flippedValue(field, storedIn(slot.line, field)) });
  const moved: Record<string, number> = {};
  for (const each of fieldsOf(flipped)) {
    if (readInWords(each)) continue;
    const value = storedIn(flipped.line, each.name);
    const pick = slotPick(flipped, each.name);
    if (typeof value !== 'number' || pick.kind !== 'number' || withinPick(pick, value)) continue;
    moved[each.name] = Math.min(pick.max, Math.max(pick.min, value));
  }
  return withValues(flipped, moved);
}

/** `slot` with its line's fields holding `values`, fields of the line's own kind, as a document writes it. */
function withValues<Slot extends SlotLine>(slot: Slot, values: Readonly<Record<string, unknown>>): Slot {
  // Only fields of the line's own kind change: it stays a line of its list.
  return { ...slot, line: asWritten(slot.list, { ...slot.line, ...values }) } as Slot;
}

/** Whether two slots offer the same things: the same pick, of the same content or kind of place. */
function samePick(a: SlotPick, b: SlotPick): boolean {
  if (a.kind === 'content' && b.kind === 'content') return a.content === b.content;
  if (a.kind === 'place' && b.kind === 'place')
    return a.places.length === b.places.length && a.places.every((each) => b.places.includes(each));
  return a.kind === b.kind;
}

/** What a field names: the kinds of group it takes, or its one kind of target; none for a field that
 *  names nothing. */
function targetsOf(field: LineField): readonly string[] {
  const target = LINE_TARGETS[field.value];
  if (target === undefined) return [];
  return target === 'group' ? (field.groups ?? []) : [target];
}

/** Whether `value` lies within the bounds a slot offers, for a slot that has bounds. */
function withinPick(pick: SlotPick, value: unknown): boolean {
  if (typeof value !== 'number' || !('min' in pick)) return true;
  return value >= pick.min && value <= pick.max;
}

/** Whether field `to` of `next` takes `value`, held in field `from` of `slot`: the format stores it
 *  there, the field names the same kind of thing, and its slot offers it. */
function keeps(slot: SlotLine, from: LineField, next: SlotLine, to: LineField, value: unknown): boolean {
  if (!LINE_VALUES[to.value].safeParse(value).success) return false;
  const named = targetsOf(from);
  const taken = targetsOf(to);
  const sameTarget = named.length === 0 ? taken.length === 0 : named.every((each) => taken.includes(each));
  if (!sameTarget) return false;
  if (readInWords(from) || readInWords(to)) return readInWords(from) && readInWords(to);
  const pick = slotPick(next, to.name);
  return samePick(slotPick(slot, from.name), pick) && withinPick(pick, value);
}

/**
 * `slot` switched to `kind`, another kind of its family, in `script`: a new line of `kind` that keeps
 * the value of each field of the same name the new field takes, as a seat or a count; the rest start
 * as a new line's do ({@link startedSlot}). Throws for a kind outside the line's family.
 */
export function switchedSlot<Slot extends SlotLine>(slot: Slot, kind: string, script: ScriptDocument): Slot {
  const table = slot.list === 'conditions' ? 'goals' : 'results';
  if (familyOf(table, slot.line.kind)?.kinds.includes(kind) !== true)
    throw new Error(`rules: a ${slot.line.kind} line does not switch to ${kind}`);
  // A kind of the line's family is a kind of its list.
  const next = (
    slot.list === 'conditions'
      ? { list: 'conditions', line: blankGoal(kind as ConditionKind) }
      : { list: 'actions', line: blankResult(kind as ActionKind) }
  ) as Slot;
  const was = fieldsOf(slot);
  const kept: Record<string, unknown> = {};
  for (const to of fieldsOf(next)) {
    const from = was.find((field) => field.name === to.name);
    const value = storedIn(slot.line, to.name);
    if (from !== undefined && value !== null && keeps(slot, from, next, to, value)) kept[to.name] = value;
  }
  const people = figurePeople(slot, was);
  if (people !== undefined && fieldsOf(next).some((field) => field.name === TRIBE_FIELD))
    kept[TRIBE_FIELD] = people;
  return startedSlot(filledSlot(next, kept, seatTribesOf(script)), script);
}

/** The people a line's figure names inside it, as a line naming a people in a field of its own takes it:
 *  null for a figure that names none; undefined for a line without a filled figure. */
function figurePeople(slot: SlotLine, fields: readonly LineField[]): string | null | undefined {
  const field = fields.find((each) => each.value === 'figure');
  const figure = field === undefined ? null : storedIn(slot.line, field.name);
  if (figure === null || typeof figure !== 'object') return undefined;
  return 'tribe' in figure && typeof figure.tribe === 'string' ? figure.tribe : null;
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
