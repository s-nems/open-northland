import {
  ANIMAL_AGE_JOBS,
  type AnimalAge,
  type ChestTypeName,
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  type Figure,
  type LogicSound,
  type MapMusic,
  NAMED_SEAT_PLAYER,
  type PeopleIndex,
  type PersonIdentity,
  type ScriptEffect,
  storedTribe,
  type UiControl,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import {
  type ActionLine,
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  bitOfName,
  CHEST_CONTENTS,
  COUNTED_ENEMIES,
  COUNTED_OWN,
  type ConditionLine,
  type FieldHolder,
  type Group,
  idNumber,
  type LINE_CHOICES,
  type LineField,
  type LineValue,
  type LineWeather,
  type MaskTable,
  NEUTRAL_TINT_COLOUR,
  namesMask,
  OWN_FORM,
  PERSON_TRAITS,
  type Place,
  type StoredValue,
  storedIn,
  THIS_SEAT,
  UNTAGGED_GROUPS,
  untaggedKind,
  WEATHER_DENSITY_STEP,
} from '@open-northland/map-format';
import { jobOfIdentity, pairOfFigure } from '../../objects/played.js';
import { NO_GROUP, TRAIT_PRESETS } from '../catalogue.js';
import { fill } from './template.js';
import type { CountForms, RuleVocabulary } from './vocabulary.js';

type ContentKind = 'tribe' | 'job' | 'vehicleType' | 'good' | 'houseType' | 'landscape';

/** The fields a building's set, variant and stage stand in, which its house type's slot picks. */
type BuildingPart = 'set' | 'variant' | 'stage';

type SlotsOf<Line> = Line extends unknown
  ? {
      [Field in keyof Line]-?: Field extends 'kind' | BuildingPart
        ? never
        : NonNullable<Line[Field]> extends boolean | LineWeather
          ? never
          : Field;
    }[keyof Line]
  : never;
/** A field a sentence shows as a slot, or as a chip beside it, by name: every field of a typed line
 *  but one a flip switches, a flag or a choice of two, which its template reads, and the parts of a
 *  building its house type's slot picks. */
export type SlotName = SlotsOf<ConditionLine | ActionLine>;

/** A thing of the script with a number of its own beside its optional name. */
export interface Numbered {
  readonly label?: string | undefined;
  readonly number: number;
  /** Every map of the map has it, so its number counts among those alone. */
  readonly shared?: boolean | undefined;
}

/** A counter, with the names its author gave some of its values. */
export interface NamedCounter extends Numbered {
  readonly values?: readonly { readonly value: number; readonly label: string }[] | undefined;
}

/** A question, with the words of each of its answers in the shown language, in their order; undefined for
 *  an answer without words. */
export interface NamedQuestion extends Numbered {
  readonly answers: readonly (string | undefined)[];
}

/** What the slots of a sentence name, in the shown language: the game's words and the map's things.
 *  A lookup answers undefined for an id the map lacks, and the sentence shows the id. */
export interface SentenceNames {
  /** The seat's authored name, else its lobby colour name, else what a seat the roster lacks reads
   *  as; undefined leaves the bare number, as an example's seat reads. */
  seatName(seat: number): string | undefined;
  /** The tribe slug the seat plays. */
  seatTribe(seat: number): string | undefined;
  /** The content's people, which say the job a figure or an identity is played as. */
  readonly people: PeopleIndex;
  /** A content record's name as the game's catalogue gives it. */
  content(kind: ContentKind, name: string): string;
  stance(stance: 'friend' | 'neutral' | 'enemy'): string;
  /** The sound bank's own name of the group a script sound plays. */
  sound(sound: LogicSound): string | undefined;
  /** The name a recording of the map reads under, as the map's files name it. */
  recording(id: string): string | undefined;
  /** The name a film of the map reads under, as the map's files name it. */
  film(id: string): string | undefined;
  /** A piece of the original's music, as the music picker names it. */
  music(piece: MapMusic): string;
  /** What a chest of contents type `contents` hands out, the chest the graphic `object` is, a wooden
   *  one without it; undefined for one that hands out nothing. */
  chestType(contents: ChestTypeName, object: string | null): string | undefined;
  place(id: string): Place | undefined;
  group(id: string): Group | undefined;
  /** `number` is the rule's run number. */
  rule(id: string): Numbered | undefined;
  /** `number` is the slot. */
  tribute(id: string): Numbered | undefined;
  /** `label` is the author's name, else the caption in the shown language; `number` is its id's. */
  button(id: string): Numbered | undefined;
  /** `label` is the author's name, else the title in the shown language; `number` is its id's. */
  question(id: string): NamedQuestion | undefined;
  /** `number` is the slot. */
  signal(id: string): Numbered | undefined;
  /** `number` is the number of its id; `values` are the values the author named. */
  counter(id: string): NamedCounter | undefined;
  page(id: string): string | undefined;
  subMap(id: string): string | undefined;
  /** The text in the shown language. */
  text(id: string): string | undefined;
  /** The name of the look `recipes` dress a person in, as the clothing pick names it; never asked for
   *  none. */
  clothing(recipes: readonly string[]): string;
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

/**
 * Who `figure` is, of a seat of people `own`: the job the content plays him as by its name, with the
 * people he names where it is not the seat's; a monster by its species' job. One the content plays
 * as nobody reads as his profession or species.
 */
export function figureText(figure: Figure, own: string | undefined, context: SentenceContext): string {
  const { names } = context;
  const pair = pairOfFigure(figure, own, names.people);
  if ('species' in figure) return monsterText(figure.species, pair, context);
  const named = withSex(names.content('job', pair?.job ?? figure.profession), figure, pair?.tribe, context);
  const people = storedTribe(figure.tribe, own);
  if (people === undefined) return named;
  return fill(context.vocabulary.values.ofPeople, {
    figure: named,
    people: names.content('tribe', people),
  });
}

/** A monster of `species`, which the content plays as `pair`: by its people's name, a form that is not
 *  the people's own with the job it is played as. */
export function monsterText(
  species: string,
  pair: { readonly tribe: string; readonly job: string } | undefined,
  context: Pick<SentenceContext, 'names' | 'vocabulary'>,
): string {
  const { names } = context;
  if (pair === undefined || pair.tribe === species) return names.content('tribe', pair?.tribe ?? species);
  return fill(context.vocabulary.values.monsterForm, {
    monster: names.content('tribe', pair.tribe),
    form: names.content('job', pair.job),
  });
}

/** Who `identity` is among the people of a seat of people `own`, as {@link figureText} names him. */
export function identityText(
  identity: PersonIdentity,
  own: string | undefined,
  context: SentenceContext,
): string {
  const job = jobOfIdentity(identity, context.names.people, own);
  return withSex(context.names.content('job', job ?? identity.profession), identity, own, context);
}

/** `named`, the name of civilian `identity` of people `tribe`, with his sex where the other sex reads
 *  the same, as the game's two babies do; a slot's list tells them apart alike. */
function withSex(
  named: string,
  identity: PersonIdentity,
  tribe: string | undefined,
  context: SentenceContext,
): string {
  if (identity.profession !== CIVILIAN_PROFESSION) return named;
  const female = identity.sex === FEMALE_SEX;
  const { sex: _own, ...sexless } = identity;
  const other = jobOfIdentity(
    female ? sexless : { ...sexless, sex: FEMALE_SEX },
    context.names.people,
    tribe,
  );
  if (other === undefined || context.names.content('job', other) !== named) return named;
  const { values } = context.vocabulary;
  return fill(female ? values.female : values.male, { figure: named });
}

/** How a slot reads beyond its stored kind. */
interface SlotStyle {
  /** A level the game counts from one. */
  readonly fromOne: boolean;
}

/** Info lines read 1 to 5 from the top, as the player sees them. */
const FIRST_INFO_LINE = 1;
const SECONDS_PER_MINUTE = 60;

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

export function numberedText(thing: Numbered | undefined, id: string, context: SentenceContext): string {
  if (thing === undefined) return id;
  return thing.label === undefined
    ? fill(
        thing.shared === true ? context.vocabulary.values.sharedNumbered : context.vocabulary.values.numbered,
        {
          number: thing.number,
        },
      )
    : quoted(thing.label, context);
}

/** A seat as a sentence names it: its number and name, or its bare number without one; script player
 *  20 by the form the line reads it in, and whose units a counting line counts by the units' words. */
export function seatText(value: number | string, context: SentenceContext): string {
  const { values } = context.vocabulary;
  if (value === THIS_SEAT) return values.thisSeat;
  if (value === COUNTED_OWN) return values.ownUnits;
  if (value === COUNTED_ENEMIES) return values.enemyUnits;
  if (typeof value === 'string') {
    return fill(values.seat, {
      number: NAMED_SEAT_PLAYER,
      name: value === 'every' ? values.every : values.wild,
    });
  }
  const name = context.names.seatName(value);
  return name === undefined ? String(value) : fill(values.seat, { number: value, name });
}

/** Seats by number, a run of neighbours as its ends: „0-3, 6”. */
export function seatRanges(seats: readonly number[], joiner: string): string {
  const runs: [first: number, last: number][] = [];
  for (const seat of [...new Set(seats)].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run !== undefined && seat === run[1] + 1) run[1] = seat;
    else runs.push([seat, seat]);
  }
  return runs.map(([first, last]) => (first === last ? String(first) : `${first}-${last}`)).join(joiner);
}

/** A place as a sentence names it: its name in quotes, or its node and size. */
export function placeText(id: string, context: SentenceContext): string {
  const place = context.names.place(id);
  if (place === undefined) return id;
  if (place.label !== undefined) return quoted(place.label, context);
  const { values } = context.vocabulary;
  if ('follows' in place && place.follows !== undefined)
    return fill(values.following, { group: groupText(place.follows, context) });
  if (place.kind === 'route') {
    const [first, last] = [place.nodes[0], place.nodes.at(-1)];
    return fill(values.route, {
      x: first?.hx ?? 0,
      y: first?.hy ?? 0,
      toX: last?.hx ?? 0,
      toY: last?.hy ?? 0,
    });
  }
  const at = { x: place.hx, y: place.hy };
  switch (place.kind) {
    case 'point':
      return fill(values.point, at);
    case 'area':
      return fill(values.area, { ...at, range: counted(place.range, values.hexes, context) });
    case 'square':
      return fill(values.square, { ...at, range: counted(place.range, values.hexes, context) });
  }
}

/** A group as a sentence names it: its name in quotes, or its number; no group by the number the game
 *  keeps for none. */
export function groupText(id: string, context: SentenceContext): string {
  const { values } = context.vocabulary;
  const untagged = untaggedKind(id);
  if (untagged !== undefined)
    return fill(values[UNTAGGED_GROUPS[untagged]], { number: UNTAGGED_GROUP_NUMBER });
  if (id === 'none') return fill(values.noGroup, { number: UNTAGGED_GROUP_NUMBER });
  const group = context.names.group(id);
  return numberedText(group && { label: group.label, number: idNumber(group.id) }, id, context);
}

export function ruleText(id: string, context: SentenceContext): string {
  const rule = context.names.rule(id);
  if (rule === undefined) return id;
  const { values } = context.vocabulary;
  return rule.label === undefined
    ? fill(values.rule, { number: rule.number })
    : fill(values.namedRule, { number: rule.number, name: quoted(rule.label, context) });
}

/** The words of the named bits among `names`, in order, then the bits no name of `table` stands for as
 *  one number. */
function namesText(
  names: readonly string[],
  table: MaskTable,
  words: Readonly<Record<string, string>>,
  context: SentenceContext,
): string {
  const { values } = context.vocabulary;
  const named = names.filter((name) => Object.hasOwn(table, name));
  const rest = namesMask(
    table,
    names.filter((name) => !Object.hasOwn(table, name)),
  );
  const parts = named.map((name) => words[name] ?? name);
  if (rest !== 0) parts.push(fill(values.otherTraits, { mask: rest }));
  return parts.length === 0 ? values.none : parts.join(values.list);
}

/** A person's behavior: a preset's name, else its traits. */
function traitsText(names: readonly string[], context: SentenceContext): string {
  const preset = TRAIT_PRESETS.find(
    (candidate) =>
      candidate.traits.length === names.length && candidate.traits.every((trait, at) => trait === names[at]),
  );
  const { traits } = context.vocabulary;
  return preset === undefined ? namesText(names, PERSON_TRAITS, traits, context) : traits[preset.name];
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

function tintText(value: string, context: SentenceContext): string {
  const { values } = context.vocabulary;
  return value === NEUTRAL_TINT_COLOUR ? values.noTint : fill(values.tint, { colour: value });
}

/** A sound by the sound bank's name of its group, else the one the script stores. */
function soundText(sound: LogicSound, context: SentenceContext): string {
  const name = context.names.sound(sound);
  return name === undefined ? sound : quoted(name, context);
}

function recordingText(id: string, context: SentenceContext): string {
  const name = context.names.recording(id);
  return name === undefined ? id : quoted(name, context);
}

function filmText(id: string, context: SentenceContext): string {
  const name = context.names.film(id);
  return name === undefined ? id : quoted(name, context);
}

/** The music a line plays: a piece by its name, a recording by its file's, or the map's own again. */
function musicText(music: string | { readonly recording: string }, context: SentenceContext): string {
  if (typeof music !== 'string') return recordingText(music.recording, context);
  if (music === 'mapMusic') return context.vocabulary.values.mapMusic;
  return quoted(context.names.music(music as MapMusic), context);
}

/** The fields of its line a slot reads beside its own: the graphic of the chest whose contents it
 *  names. */
export interface SlotBeside {
  readonly object: string | null;
}
/** The field of a line that holds the value its counter is set to or compared with. */
const COUNTER_VALUE_FIELD = 'value';

/** The named values of the counter `line` names, for its field `name` that holds one; none for another
 *  field, as an amount added is no value of the counter. */
export function namedValues(
  line: FieldHolder,
  name: string,
  names: Pick<SentenceNames, 'counter'>,
): NonNullable<NamedCounter['values']> {
  const counter = name === COUNTER_VALUE_FIELD ? storedIn(line, 'counter') : undefined;
  return (typeof counter === 'string' ? names.counter(counter)?.values : undefined) ?? [];
}

/** The field of a line that names the question whose answer it holds. */
const QUESTION_FIELD = 'question';

/** Answer `answer` of the question `line` names, counted from 1: its words in quotes, else the number. */
export function questionAnswerText(answer: number, line: FieldHolder, context: SentenceContext): string {
  const question = storedIn(line, QUESTION_FIELD);
  const words =
    typeof question === 'string' ? context.names.question(question)?.answers[answer - 1] : undefined;
  return words === undefined ? String(answer) : quoted(words, context);
}

/** Value `value` of a counter by its name among `named`, else the number. */
export function counterValueText(
  value: number,
  named: ReturnType<typeof namedValues>,
  context: SentenceContext,
): string {
  const label = named.find((each) => each.value === value)?.label;
  return label === undefined ? String(value) : quoted(label, context);
}

/** The values a field may hold as text. */
type TextValue = {
  [Value in LineValue]: Extract<StoredValue<Value>, string> extends never ? never : Value;
}[LineValue];
/** The text a sentence has no words of its own for: a closed choice, which its line's readings tell apart,
 *  and the parts of a building's look, which its house type's slot picks. */
type ToldElsewhere = keyof typeof LINE_CHOICES | 'buildingSet' | 'buildingVariant';

/** How a filled field reads in a sentence. */
export function slotText(
  { value: kind }: LineField,
  value: string | number | boolean | object,
  { object }: SlotBeside,
  style: SlotStyle,
  context: SentenceContext,
): string {
  const { names } = context;
  if (Array.isArray(value)) {
    const listed: readonly string[] = value;
    switch (kind) {
      case 'personTraits':
        return traitsText(listed, context);
      case 'animalTraits':
        return namesText(listed, ANIMAL_TRAITS, context.vocabulary.animalTraits, context);
      case 'chestContents':
        return namesText(listed, CHEST_CONTENTS, context.vocabulary.chests, context);
      case 'rules':
        return listed.map((id) => ruleText(id, context)).join(context.vocabulary.values.list);
      case 'palettes':
        return listed.length === 0 ? context.vocabulary.values.ownLook : names.clothing(listed);
      default:
        return '';
    }
  }
  if (typeof value === 'number') {
    switch (kind) {
      case 'seconds':
      case 'minSeconds':
        return duration(value, context);
      case 'limit':
        return fill(context.vocabulary.values.limit, { count: value });
      case 'sightRange':
        return counted(value, context.vocabulary.values.sightRange, context);
      case 'density':
        return fill(context.vocabulary.values.density, { percent: value / WEATHER_DENSITY_STEP });
      case 'infoLine':
        return String(value + FIRST_INFO_LINE);
      case 'count':
        return String(style.fromOne ? value + 1 : value);
      case 'seat':
      case 'wildSeat':
      case 'everySeat':
      case 'countedSeat':
        return seatText(value, context);
      default:
        return String(value);
    }
  }
  if (typeof value !== 'string') {
    if (
      (kind === 'music' || kind === 'sound') &&
      typeof value === 'object' &&
      'recording' in value &&
      typeof value.recording === 'string'
    )
      return recordingText(value.recording, context);
    return kind === 'map' || kind === 'separateMap' ? mapText(value, context) : '';
  }
  switch (kind) {
    case 'seat':
    case 'wildSeat':
    case 'everySeat':
    case 'countedSeat':
      return seatText(value, context);
    case 'speciesForm': {
      if (value === OWN_FORM) return context.vocabulary.values.ownForm;
      if (names.people.species.includes(value)) {
        const played = names.people.played({ species: value }, undefined);
        if (!('miss' in played)) return monsterText(value, played, context);
      }
      return names.content('tribe', value);
    }
    case 'tribe': {
      // A shapeshift may name a monster species; a species list also names animals.
      if (names.people.species.includes(value)) {
        const played = names.people.played({ species: value }, undefined);
        if (!('miss' in played)) return monsterText(value, played, context);
      }
      return names.content(kind, value);
    }
    case 'vehicleType':
    case 'good':
    case 'houseType':
    case 'landscape':
      return names.content(kind, value);
    case 'building':
      // A building a line stands reads as its house type, whatever look of it the line names.
      return names.content('houseType', value);
    case 'point':
    case 'pointOrClear':
    case 'pointOrAnywhere':
    case 'area':
    case 'square':
    case 'route':
    case 'pointOrRoute':
    case 'movedPlace':
      return placeText(value, context);
    case 'areaOrWholeMap':
      return value === 'wholeMap' ? context.vocabulary.values.wholeMap : placeText(value, context);
    case 'people':
    case 'vehicles':
    case 'buildings':
    case 'animals':
    case 'newPeopleOrKeep':
    case 'newVehiclesOrKeep':
    case 'newBuildingsOrKeep':
      // A count that takes what it counts out of its groups reads it in words (`COUNTED_GROUP`).
      return value === NO_GROUP ? context.vocabulary.values.ownGroups : groupText(value, context);
    case 'newPeople':
    case 'newVehicles':
    case 'newBuildings':
    case 'newAnimals':
    case 'buildingsOrNone':
    case 'group':
    case 'namedGroup':
      return groupText(value, context);
    case 'limit':
      return context.vocabulary.values.all;
    case 'sightRange':
      return context.vocabulary.values.normalSight;
    case 'buildingTrait':
      // A building's trait reads as its bit, which the sentence's reading names where the game knows it.
      return String(bitOfName(BUILDING_TRAITS, value) ?? value);
    case 'rule':
      return ruleText(value, context);
    case 'tribute':
      return numberedText(names.tribute(value), value, context);
    case 'button':
      return numberedText(names.button(value), value, context);
    case 'question':
      return numberedText(names.question(value), value, context);
    case 'signal':
      return numberedText(names.signal(value), value, context);
    case 'counter':
      return numberedText(names.counter(value), value, context);
    case 'text':
    case 'textOrNone': {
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
    case 'sound':
      return soundText(value as LogicSound, context);
    case 'music':
      return musicText(value, context);
    case 'mapFilm':
      return filmText(value, context);
    case 'pointOrEverywhere':
      return value === 'everywhere' ? context.vocabulary.values.everywhere : placeText(value, context);
    case 'uiControl':
      // The label quotes the word the control shows, in the language's own marks.
      return context.vocabulary.controls[value as UiControl] ?? String(value);
    case 'effect':
      return context.vocabulary.effects[value as ScriptEffect] ?? String(value);
    case 'animalAge':
      return names.content('job', ANIMAL_AGE_JOBS[value as AnimalAge]);
    case 'chestType':
      return names.chestType(value as ChestTypeName, object) ?? context.vocabulary.values.emptyChest;
    case 'stance':
      return value === 'friend' || value === 'neutral' || value === 'enemy' ? names.stance(value) : value;
    case 'tint':
      return tintText(value, context);
    default:
      kind satisfies Exclude<LineValue, TextValue> | ToldElsewhere;
      return value;
  }
}
