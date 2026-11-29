import {
  ANIMAL_FLAG,
  MAP_WEATHER_DENSITY_FULL,
  MISSION_BEHAVIOUR,
  MISSION_CHEST_KINDS,
  MISSION_WEATHER_DENSITY_SCALE,
} from '@open-northland/data';
import {
  type Group,
  type LineField,
  NAMED_SEAT_PLAYER,
  type Place,
  type TypedGoal,
  type TypedResult,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data/map-format';
import { NO_TINT } from '../../terrain/tint-stroke.js';
import { TRAIT_PRESETS } from '../catalogue.js';
import { fill } from './template.js';
import type { CountForms, RuleVocabulary } from './vocabulary.js';

export type ContentKind = 'tribe' | 'job' | 'vehicleType' | 'good' | 'houseType' | 'landscape';

type SlotsOf<Line> = Line extends unknown
  ? {
      [Field in keyof Line]-?: Field extends 'op'
        ? never
        : NonNullable<Line[Field]> extends boolean
          ? never
          : Field;
    }[keyof Line]
  : never;
/** A field a sentence shows as a slot, by name: every field of a typed line but a flag, which its
 *  template reads. */
export type SlotName = SlotsOf<TypedGoal | TypedResult>;

/** A thing of the script with a number of its own beside its optional name. */
export interface Numbered {
  readonly label?: string | undefined;
  readonly number: number;
}

/** What the slots of a sentence name, in the shown language: the game's words and the map's things.
 *  A lookup answers undefined for an id the map lacks, and the sentence shows the id. */
export interface SentenceNames {
  /** The seat's authored name, else its lobby colour name, else what a seat the roster lacks reads
   *  as; undefined leaves the bare number, as an example's seat reads. */
  seatName(seat: number): string | undefined;
  /** The tribe slug the seat plays. */
  seatTribe(seat: number): string | undefined;
  /** A content record's name as the game's catalogue gives it. */
  content(kind: ContentKind, name: string): string;
  /** A `[GfxHouse]` record on its chain, named with its level as the game names it. */
  building(house: string, level: number | null): string;
  stance(stance: 'friend' | 'neutral' | 'enemy'): string;
  /** The sound bank's own name of the group a script sound id plays. */
  sound(id: number): string | undefined;
  place(id: string): Place | undefined;
  group(id: string): Group | undefined;
  /** `number` is the rule's run number. */
  rule(id: string): Numbered | undefined;
  /** `number` is the slot. */
  tribute(id: string): Numbered | undefined;
  /** `number` is the slot. */
  signal(id: string): Numbered | undefined;
  page(id: string): string | undefined;
  subMap(id: string): string | undefined;
  /** The text in the shown language. */
  text(id: string): string | undefined;
}

/** What a sentence is rendered with. */
export interface SentenceContext {
  readonly vocabulary: RuleVocabulary;
  readonly names: SentenceNames;
  /** The form of `forms` that `count` takes in the vocabulary's language. */
  plural(count: number, forms: CountForms): string;
  /** Seconds between two checks of the rules. */
  readonly checkSeconds: number;
  /** Leaves the parenthesised asides out of every line, as a rule's one-line form reads it. */
  readonly brief?: boolean;
}

/** How a slot reads beyond its stored kind. */
interface SlotStyle {
  /** A level the game counts from one. */
  readonly fromOne: boolean;
  /** A mask of an animal's own bits. */
  readonly animalMask: boolean;
  /** A size the game reads unsigned. */
  readonly size: boolean;
}

const SECONDS_PER_MINUTE = 60;
/** A script's density at the full weather density, past which the game clamps it. A density counts
 *  hundredths of the full one, so this reads as its percent too. */
const FULL_DENSITY_PERCENT = MAP_WEATHER_DENSITY_FULL / MISSION_WEATHER_DENSITY_SCALE;
/** Info lines read 1 to 5 from the top, as the player sees them. */
const FIRST_INFO_LINE = 1;

/** Seconds of game time in minutes and seconds, in the vocabulary's units; minutes run past 59. */
export function duration(total: number, context: SentenceContext): string {
  const { values } = context.vocabulary;
  const minutes = Math.floor(total / SECONDS_PER_MINUTE);
  const seconds = total % SECONDS_PER_MINUTE;
  if (minutes === 0) return fill(values.seconds, { seconds });
  if (seconds === 0) return fill(values.minutes, { minutes });
  return fill(values.minutesSeconds, { minutes, seconds });
}

/** `{count}` of `forms` filled with `count` in the form its number takes. */
function counted(count: number, forms: CountForms, context: SentenceContext): string {
  return fill(context.plural(count, forms), { count });
}

function quoted(text: string, context: SentenceContext): string {
  return fill(context.vocabulary.values.quoted, { text });
}

function numberedText(thing: Numbered | undefined, id: string, context: SentenceContext): string {
  if (thing === undefined) return id;
  return thing.label === undefined
    ? fill(context.vocabulary.values.numbered, { number: thing.number })
    : quoted(thing.label, context);
}

/** A seat as a sentence names it: its number and name, or its bare number without one; script player
 *  20 by the form the line reads it in. */
export function seatText(value: number | string, context: SentenceContext): string {
  const { values } = context.vocabulary;
  if (typeof value === 'string') {
    return fill(values.seat, {
      number: NAMED_SEAT_PLAYER,
      name: value === 'every' ? values.every : values.wild,
    });
  }
  const name = context.names.seatName(value);
  return name === undefined ? String(value) : fill(values.seat, { number: value, name });
}

/** A place as a sentence names it: its name in quotes, or its node and size. */
export function placeText(id: string, context: SentenceContext): string {
  const place = context.names.place(id);
  if (place === undefined) return id;
  if (place.label !== undefined) return quoted(place.label, context);
  const { values } = context.vocabulary;
  const at = { x: place.hx, y: place.hy };
  switch (place.kind) {
    case 'point':
      return fill(values.point, at);
    case 'area':
      return fill(values.area, { ...at, range: counted(place.range, values.hexes, context) });
    case 'square':
      return fill(values.square, { ...at, half: counted(place.half, values.hexes, context) });
  }
}

/** A group as a sentence names it: its name in quotes, or its number. */
export function groupText(id: string, context: SentenceContext): string {
  if (id === 'untagged') return fill(context.vocabulary.values.untagged, { number: UNTAGGED_GROUP_NUMBER });
  const group = context.names.group(id);
  return numberedText(group, id, context);
}

function ruleText(id: string, context: SentenceContext): string {
  const rule = context.names.rule(id);
  if (rule === undefined || rule.label !== undefined) return numberedText(rule, id, context);
  return fill(context.vocabulary.values.rule, { number: rule.number });
}

/** The words of the named bits set in `mask`, then the bits left over as one number. */
function maskText(
  mask: number,
  bits: Readonly<Record<string, number>>,
  words: Readonly<Record<string, string>>,
  context: SentenceContext,
): string {
  const { values } = context.vocabulary;
  const parts: string[] = [];
  let rest = mask >>> 0;
  for (const [name, bit] of Object.entries(bits)) {
    if ((rest & bit) === 0) continue;
    parts.push(words[name] ?? name);
    rest = (rest & ~bit) >>> 0;
  }
  if (rest !== 0) parts.push(fill(values.otherTraits, { mask: rest }));
  return parts.length === 0 ? values.none : parts.join(values.list);
}

/** A human's behaviour: a preset's name, else its traits. */
function traitsText(mask: number, context: SentenceContext): string {
  const preset = TRAIT_PRESETS.find((candidate) => candidate.mask === mask);
  const { traits } = context.vocabulary;
  return preset === undefined ? maskText(mask, MISSION_BEHAVIOUR, traits, context) : traits[preset.name];
}

function mapText(value: unknown, context: SentenceContext): string {
  if (typeof value === 'object' && value !== null && 'campaign' in value && 'mission' in value) {
    const { campaign, mission } = value;
    return fill(context.vocabulary.values.campaignMap, {
      campaign: String(campaign),
      mission: String(mission),
    });
  }
  const id = String(value);
  const title = context.names.subMap(id);
  return title === undefined ? id : quoted(title, context);
}

function integerText(name: string, value: number, style: SlotStyle, context: SentenceContext): string {
  const { values } = context.vocabulary;
  if (name === 'chestKinds') return maskText(value, MISSION_CHEST_KINDS, context.vocabulary.chests, context);
  // The game clamps a density to none and the full density (reading); a stored value past them shows
  // beside what the game makes of it.
  if (name === 'density') {
    const percent = Math.min(Math.max(value, 0), FULL_DENSITY_PERCENT);
    return percent === value
      ? fill(values.density, { percent })
      : fill(values.densityClamped, { value: String(value), percent });
  }
  if (name === 'tint') return value === NO_TINT ? values.noTint : fill(values.tint, { index: value });
  if (style.size && value < 0) return values.largest;
  if (name === 'sound') {
    const sound = context.names.sound(value);
    return sound === undefined ? String(value) : quoted(sound, context);
  }
  return String(style.fromOne ? value + 1 : value);
}

/** How a filled field reads in a sentence; `level` stands beside a building. */
export function slotText(
  { name, value: kind }: LineField,
  value: string | number | boolean | object,
  level: number | null,
  style: SlotStyle,
  context: SentenceContext,
): string {
  const { names } = context;
  if (typeof value === 'number') {
    switch (kind) {
      case 'seconds':
        return duration(value, context);
      case 'mask':
        return style.animalMask
          ? maskText(value, ANIMAL_FLAG, context.vocabulary.animalTraits, context)
          : traitsText(value, context);
      case 'infoLine':
        return String(value + FIRST_INFO_LINE);
      case 'integer':
        return integerText(name, value, style, context);
      case 'seat':
      case 'wildSeat':
      case 'everySeat':
        return seatText(value, context);
      default:
        return String(value);
    }
  }
  if (typeof value !== 'string')
    return kind === 'map' || kind === 'separateMap' ? mapText(value, context) : '';
  switch (kind) {
    case 'seat':
    case 'wildSeat':
    case 'everySeat':
      return seatText(value, context);
    case 'tribe':
    case 'job':
    case 'vehicleType':
    case 'good':
    case 'houseType':
    case 'landscape':
      return names.content(kind, value);
    case 'house':
      return names.building(value, level);
    case 'point':
    case 'area':
    case 'areaOrWholeMap':
    case 'square':
      return placeText(value, context);
    case 'people':
    case 'peopleOrKeep':
    case 'vehicles':
    case 'buildings':
    case 'animals':
      return groupText(value, context);
    case 'rule':
      return ruleText(value, context);
    case 'tribute':
      return numberedText(names.tribute(value), value, context);
    case 'signal':
      return numberedText(names.signal(value), value, context);
    case 'text': {
      const text = names.text(value);
      return text === undefined ? context.vocabulary.values.noText : quoted(text, context);
    }
    case 'page': {
      const label = names.page(value);
      return label === undefined ? value : quoted(label, context);
    }
    case 'map':
    case 'separateMap':
      return mapText(value, context);
    case 'stance':
      return value === 'friend' || value === 'neutral' || value === 'enemy' ? names.stance(value) : value;
    default:
      return value;
  }
}
