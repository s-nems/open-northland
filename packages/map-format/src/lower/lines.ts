import type {
  AnimalAge,
  BuildingIdentity,
  ChestTypeName,
  Figure,
  LogicSound,
  MissionGoal,
  MissionLookRef,
  MissionNameRef,
  MissionPlaceNow,
  MissionPoint,
  MissionResult,
  PersonIdentity,
  ScriptMusic,
} from '@open-northland/data';
import {
  ANIMAL_AGE_JOBS,
  CHEST_TYPES,
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  figureMembership,
  HERO_PROFESSION,
  INT32_MAX,
  KEEP_GROUP_NUMBER,
  logicSoundCode,
  NAMED_SEAT_PLAYER,
  SOLDIER_PROFESSION,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import { idNumber, SUB_MAP_CAMPAIGN_ID } from '../ids.js';
import type { MapMusicChoice } from '../meta.js';
import { FIRST_BUILDING_STAGE } from '../script/building.js';
import type { Group, Place, SeatTribe } from '../script/document.js';
import {
  type ActionLine,
  COUNTED_OWN,
  type ConditionLine,
  type FieldHolder,
  GOAL_FIELDS,
  GOAL_PICKS,
  HALF_TIME_MIN_SECONDS,
  type LineField,
  type LinePick,
  type LineValue,
  linePick,
  NAMED_FORMS,
  NORMAL_SIGHT,
  picksByKind,
  RESULT_FIELDS,
  RESULT_PICKS,
  SEAT_VALUES,
  SHARE_WHOLE_PCT,
  storedIn,
  untaggedKind,
  WEATHER_DENSITY_STEP,
} from '../script/lines.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  bitOfName,
  CHEST_CONTENTS,
  type MaskTable,
  namesMask,
  PERSON_TRAITS,
} from '../script/masks.js';
import { NUMBER_SOURCE_FIELDS, type NumberSource, numberSourceOf } from '../script/numbers.js';
import { THIS_SEAT } from '../script/seats.js';
import { type TintColour, tintValue } from '../tint.js';
import type { LoweringNames } from './names.js';
import { filled, named, ScriptNotLowered } from './refusal.js';

/** What the lines of a script name by id. */
export interface LineScope {
  readonly places: ReadonlyMap<string, Place>;
  /** The index among the script's places of each place a rule moves. */
  readonly movedPlaces: ReadonlyMap<string, number>;
  readonly groups: ReadonlyMap<string, Group>;
  /** The seat the lines run for: a rule's for each seat, or a computer plan's seat. */
  readonly seat?: number;
  /** The index in run order of each rule a line names as one: a rule for each seat by the one run
   *  for {@link player}. */
  readonly rules: Pick<ReadonlyMap<string, number>, 'get'>;
  /** The indexes in run order of each rule for each seat, in the order of its seats. */
  readonly ruleCopies: ReadonlyMap<string, readonly number[]>;
  /** Each counter's place among those the script runs: the map's shared ones first. */
  readonly counters: ReadonlyMap<string, number>;
  /** The signals and tributes, whose ids carry their slots. */
  readonly signals: ReadonlyMap<string, { readonly id: string }>;
  readonly tributes: ReadonlyMap<string, { readonly id: string }>;
  /** Each button's place among the script's buttons. */
  readonly buttons: ReadonlyMap<string, number>;
  /** Each question's place among the script's questions. */
  readonly questions: ReadonlyMap<string, number>;
  /** The map's sub-maps, in the order the lowered pairs number them from 1. */
  readonly subMaps: readonly string[];
  /** The map's recordings, in the order a line's recording lowers to its place among them
   *  (`recordingIds`). */
  readonly recordings: readonly string[];
  /** The map's films, in the order a line's film lowers to its place among them (`filmIds`). */
  readonly films: readonly string[];
  /** The look a line's building names in the content. */
  readonly building: LoweringNames['building'];
  /** Whether a species name is a monster species rather than an animal one. */
  readonly isMonster: LoweringNames['isMonster'];
  /** The tribe and job a line's figure is played as, the job a person of an identity holds, and the job
   *  of its identity's profession. */
  readonly figure: LoweringNames['figure'];
  readonly identity: LoweringNames['identity'];
  readonly professionJob: LoweringNames['professionJob'];
  readonly seatTribe: SeatTribe;
}

type PlaceKind = Place['kind'];
/** The parameters of the line the game runs, by name. */
type Params = Record<string, unknown>;

/** The parameters of ours the whole map and a cleared marker are said by. */
const WHOLE_MAP_PARAM = 'wholeMap';
const CLEAR_PARAM = 'clear';
/** The parameters of ours a soldier's weapon good, a civilian's stage, a woman's sex and a hero are named
 *  by, beside the job of the profession, and the parameter a monster's species is named by. */
const WEAPON_PARAM = 'weapon';
const STAGE_PARAM = 'stage';
const FEMALE_PARAM = 'female';
const HERO_PARAM = 'hero';
const SPECIES_PARAM = 'species';
/** The parameter a sound line names a recording of the map in, by its place among the recordings. */
const RECORDING_PARAM = 'recording';
/** The original's parameter a line names a person's job by. */
const JOB_PARAM = 'job';
/** The opcodes that make people, of which a monster is made of its species alone. */
const SPAWN_OPCODES: ReadonlySet<string> = new Set(['SetHuman', 'SetHumanX']);
/** The parameter of ours that holds what the game reads from the map, by the parameter it stands for. */
const LIVE_PARAM = 'live';
/** The parameter of ours that says where the places of a line that move stand. */
const AT_PARAM = 'at';
/** The parameter of ours that names the kind of a group a line reads of any kind. */
const GROUP_KIND_PARAM = 'groupKind';
/** The parameter of ours that pins what a line makes to the people it names (`figureMembership`). */
const PINNED_PARAM = 'pinned';
/** The amount the game reads as no limit. */
const NO_LIMIT = 0;
const ORIGIN: MissionPoint = { hx: 0, hy: 0 };

/** The place `id` names, which must be of `kind`. */
export function placeOf<Kind extends PlaceKind>(
  scope: Pick<LineScope, 'places'>,
  id: string,
  kind: Kind,
  where: string,
): Extract<Place, { kind: Kind }> {
  const place = named(scope.places, id, where);
  if (place.kind !== kind) throw new ScriptNotLowered('danglingReference', `${where} (${id})`);
  return place as Extract<Place, { kind: Kind }>;
}

/** The seat a line that names its rule's own runs for. */
function ownSeat(scope: LineScope, where: string): number {
  if (scope.seat === undefined) throw new ScriptNotLowered('noSeat', where);
  return scope.seat;
}

/** The mission object id a group field holds: no group, and the untagged of a kind, are the number the
 *  game keeps for none. */
function groupNumber(scope: LineScope, value: string, where: string): number {
  if (value === 'none' || untaggedKind(value) !== undefined) return UNTAGGED_GROUP_NUMBER;
  if (value === 'keep') return KEEP_GROUP_NUMBER;
  return idNumber(named(scope.groups, value, where).id);
}

/**
 * The point of place `id`, whose parameters are `into`: its node, with where it stands now beside it in
 * `params` for a place that follows a group or that a rule moves.
 */
function pointOf<Kind extends PlaceKind>(
  scope: LineScope,
  id: string,
  kind: Kind,
  where: string,
  params: Params,
  into: MissionPlaceNow['params'],
): Extract<Place, { kind: Kind }> {
  const place = placeOf(scope, id, kind, where);
  const now = placeNow(scope, place, where);
  if (now !== null) params[AT_PARAM] = [...((params[AT_PARAM] as unknown[]) ?? []), { params: into, ...now }];
  return place;
}

/** Where `place` stands as the game asks: where the group it follows stands, or where a rule last moved
 *  it; null for one that stays on its node. */
function placeNow(scope: LineScope, place: Place, where: string) {
  if ('follows' in place && place.follows !== undefined) {
    const { id, kind } = named(scope.groups, place.follows, `${where}.follows`);
    return { kind: 'group', group: idNumber(id), groupKind: kind };
  }
  const moved = scope.movedPlaces.get(place.id);
  return moved === undefined ? null : { kind: 'moved', place: moved };
}

/** The place of asset `id` among `listed`, the map's recordings or its films; a line naming another
 *  asset or none names nothing. */
function assetPlace(listed: readonly string[], id: string, where: string): number {
  const at = listed.indexOf(id);
  if (at < 0) throw new ScriptNotLowered('danglingReference', `${where} (${id})`);
  return at;
}

type ScriptMusicValue = MapMusicChoice | 'mapMusic';

function scriptMusic(scope: LineScope, value: ScriptMusicValue, where: string): ScriptMusic {
  if (value === 'mapMusic') return { kind: 'listed' };
  if (typeof value === 'string') return { kind: 'piece', music: value };
  return { kind: 'recording', recording: assetPlace(scope.recordings, value.recording, where) };
}

const nameRef = (name: unknown): MissionNameRef => ({ ref: 'name', name: String(name) });

/** The table each list of names of a mask's bits is read by. */
const MASK_TABLES = {
  personTraits: PERSON_TRAITS,
  animalTraits: ANIMAL_TRAITS,
  chestContents: CHEST_CONTENTS,
} as const satisfies Readonly<Record<string, MaskTable>>;

/** `figure`, a person's, without his people: the identity a ban and a paper name. */
function figureIdentity(figure: Exclude<Figure, { readonly species: string }>): PersonIdentity {
  const { tribe: _tribe, ...identity } = figure;
  return identity;
}

/** Writes what `field` holds into the parameters it stands for; `ownTribe` is the people of the line's
 *  seat, which a figure and a vehicle that name none are of. A figure of a line that makes people names
 *  them whole; of any other line, the job a person of it holds. */
function lowerField(
  scope: LineScope,
  field: LineField,
  stored: unknown,
  where: string,
  params: Params,
  ownTribe: () => string | undefined,
  makesPeople: boolean,
): void {
  const value = filled(stored, where);
  const [first = field.name, second = first] = field.into;
  switch (field.value) {
    case 'figure': {
      const figure = value as Figure;
      const played = scope.figure(figure, ownTribe(), where);
      params[first] = nameRef(played.tribe);
      if (!makesPeople) {
        // Permission and discovery know the job a person holds, as a ban and a paper name it: a soldier's
        // whatever weapon he holds, a hero's his own, a civilian's at the stage and sex.
        params[second] = nameRef(
          'species' in figure ? played.job : scope.identity(figureIdentity(figure), where),
        );
        return;
      }
      params[second] = nameRef(played.job);
      if (played.weapon !== undefined) params[WEAPON_PARAM] = nameRef(played.weapon);
      if (played.stage !== undefined) params[STAGE_PARAM] = played.stage;
      if (played.female === true) params[FEMALE_PARAM] = true;
      if (played.hero !== undefined) params[HERO_PARAM] = nameRef(played.hero);
      if (played.species !== undefined) params[SPECIES_PARAM] = nameRef(played.species);
      return;
    }
    case 'identity': {
      // A line names the job of the profession, with a civilian's stage, a woman's sex and a hero beside it.
      const identity = value as PersonIdentity;
      params[first] = nameRef(scope.professionJob(identity, where));
      if (identity.profession === SOLDIER_PROFESSION && identity.weapon !== undefined)
        params[WEAPON_PARAM] = nameRef(identity.weapon);
      if (identity.profession === CIVILIAN_PROFESSION) {
        if (identity.stage !== undefined) params[STAGE_PARAM] = identity.stage;
        if (identity.sex === FEMALE_SEX) params[FEMALE_PARAM] = true;
      }
      if (identity.profession === HERO_PROFESSION && identity.hero !== undefined)
        params[HERO_PARAM] = nameRef(identity.hero);
      return;
    }
    case 'tribe': {
      // Only a tribe a line may leave out is absent here: it is the people of the line's seat.
      const tribe = value ?? ownTribe();
      if (tribe === undefined) throw new ScriptNotLowered('danglingReference', where);
      params[first] = nameRef(tribe);
      return;
    }
    case 'seat':
    case 'wildSeat':
    case 'everySeat':
      if (value === THIS_SEAT) params[first] = ownSeat(scope, where);
      else params[first] = typeof value === 'number' ? value : NAMED_SEAT_PLAYER;
      return;
    case 'countedSeat':
      // The reader's own is the original's count, which says nothing of its own.
      if (value === THIS_SEAT) params[first] = ownSeat(scope, where);
      else if (value !== COUNTED_OWN) params[first] = value;
      return;
    case 'pointOrEverywhere':
      // `everywhere` leaves the point out: the sound has no place.
      if (value !== 'everywhere') {
        const { hx, hy } = pointOf(scope, String(value), 'point', where, params, [first]);
        params[first] = { hx, hy };
      }
      return;
    case 'point':
    case 'pointOrClear':
    case 'pointOrAnywhere': {
      // `anywhere` picks an opcode that reads no point (`LINE_PICKS`).
      const clear = value === 'clear';
      const into = field.into.length > 1 ? ([first, second] as const) : ([first] as const);
      const { hx, hy } = clear ? ORIGIN : pointOf(scope, String(value), 'point', where, params, into);
      // A point of two number parameters gives each its coordinate.
      if (field.into.length > 1) {
        params[first] = hx;
        params[second] = hy;
      } else params[first] = { hx, hy };
      if (field.value === 'pointOrClear') params[CLEAR_PARAM] = clear;
      return;
    }
    case 'area':
    case 'areaOrWholeMap': {
      const whole = value === 'wholeMap';
      const place = whole
        ? { ...ORIGIN, range: 0 }
        : pointOf(scope, String(value), 'area', where, params, [first]);
      params[first] = { hx: place.hx, hy: place.hy };
      params[second] = place.range;
      if (field.value === 'areaOrWholeMap') params[WHOLE_MAP_PARAM] = whole;
      return;
    }
    case 'square': {
      const { hx, hy, range } = placeOf(scope, String(value), 'square', where);
      params[first] = { hx, hy };
      params[second] = range;
      return;
    }
    case 'route':
    // A point in the field picks an opcode that reads it as one (`LINE_PICKS`).
    case 'pointOrRoute': {
      const { nodes } = placeOf(scope, String(value), 'route', where);
      params[first] = nodes.map(({ hx, hy }) => ({ hx, hy }));
      return;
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
    case 'group':
      params[first] = groupNumber(scope, String(value), where);
      return;
    case 'namedGroup': {
      const group = named(scope.groups, String(value), where);
      params[first] = idNumber(group.id);
      params[GROUP_KIND_PARAM] = group.kind;
      return;
    }
    case 'movedPlace':
      params[first] = named(scope.movedPlaces, String(value), where);
      return;
    case 'rule':
      params[first] = named(scope.rules, String(value), where);
      return;
    case 'rules':
      // A rule for each seat with none run for the line's seat stands for every one of them.
      params[first] = (value as readonly string[]).flatMap((rule, at) =>
        scope.rules.get(rule) === undefined && scope.ruleCopies.has(rule)
          ? (scope.ruleCopies.get(rule) ?? [])
          : [named(scope.rules, rule, `${where}.${at}`)],
      );
      return;
    case 'counter':
      params[first] = named(scope.counters, String(value), where);
      return;
    case 'casualtySince':
      // From the start is the original's tally, which says nothing of its own.
      if (value === 'activation') params[first] = true;
      return;
    case 'musicPlay':
      if (value === 'once') params[first] = true;
      return;
    case 'hitpointUnit':
      // Points are the original's hit points, which say nothing of their own.
      if (value === 'percent') params[first] = true;
      return;
    case 'counterOperation':
      // Adding is what the line did before it had an operation, which says nothing of its own.
      if (value !== 'add') params[first] = value;
      return;
    case 'healthComparison':
      // At most is what the condition asked before it had a comparison, which says nothing of its own.
      if (value !== 'atMost') params[first] = value;
      return;
    case 'memberQuantifier':
      // Some member is what the condition asks unless it asks for every one.
      if (value === 'every') params[first] = true;
      return;
    case 'minSeconds':
      // A time drawn from half its seconds is the original's draw, which says nothing of its own.
      if (value !== HALF_TIME_MIN_SECONDS) params[first] = value;
      return;
    case 'share':
      // The whole group is every member, which draws nothing and says nothing of its own.
      if (value !== SHARE_WHOLE_PCT) params[first] = value;
      return;
    case 'textOrNone':
      if (value !== 'none') params[first] = idNumber(String(value));
      return;
    case 'text':
    case 'page':
      params[first] = idNumber(String(value));
      return;
    case 'button':
      params[first] = named(scope.buttons, String(value), where);
      return;
    case 'question':
      params[first] = named(scope.questions, String(value), where);
      return;
    case 'questionAnswer':
      // The document counts answers from 1, the game by their place.
      params[first] = Number(value) - 1;
      return;
    case 'tribute':
      params[first] = idNumber(named(scope.tributes, String(value), where).id);
      return;
    case 'signal':
      params[first] = idNumber(named(scope.signals, String(value), where).id);
      return;
    case 'map':
    case 'separateMap': {
      if (typeof value === 'string') {
        const at = scope.subMaps.indexOf(value);
        if (at < 0) throw new ScriptNotLowered('danglingReference', `${where} (${value})`);
        params[first] = SUB_MAP_CAMPAIGN_ID;
        params[second] = at + 1;
        return;
      }
      const pair = value as { readonly campaign: number; readonly mission: number };
      params[first] = pair.campaign;
      params[second] = pair.mission;
      return;
    }
    case 'vehicleType':
    case 'good':
    case 'houseType':
      params[first] = nameRef(value);
      return;
    case 'limit':
      params[first] = value === 'all' ? NO_LIMIT : value;
      return;
    case 'sightRange':
      // Normal sight is no limit, which says nothing of its own.
      if (value !== NORMAL_SIGHT) params[first] = value;
      return;
    case 'weather':
      params[first] = value === 'snow';
      return;
    case 'density':
      params[first] = Number(value) / WEATHER_DENSITY_STEP;
      return;
    case 'palettes':
      params[first] = [...(value as readonly string[])];
      return;
    case 'personTraits':
    case 'animalTraits':
    case 'chestContents':
      params[first] = namesMask(MASK_TABLES[field.value], value as readonly string[]);
      return;
    case 'buildingTrait':
      params[first] = bitOfName(BUILDING_TRAITS, String(value));
      return;
    case 'sound': {
      // A recording of the map plays by its place among the map's recordings, in place of a sound id.
      const sound = value as LogicSound | { readonly recording: string };
      if (typeof sound === 'string') params[first] = logicSoundCode(sound);
      else params[RECORDING_PARAM] = assetPlace(scope.recordings, sound.recording, where);
      return;
    }
    case 'music':
      params[first] = scriptMusic(scope, value as ScriptMusicValue, where);
      return;
    case 'mapFilm':
      params[first] = assetPlace(scope.films, String(value), where);
      return;
    case 'animalAge':
      params[first] = nameRef(ANIMAL_AGE_JOBS[value as AnimalAge]);
      return;
    case 'chestType':
      params[first] = CHEST_TYPES[value as ChestTypeName];
      return;
    case 'tint':
      params[first] = tintValue(value as TintColour);
      return;
    case 'building':
    case 'buildingSet':
    case 'buildingVariant':
    case 'buildingStage':
      // A building's fields, each filled by now, lower together in `lowerBuilding`.
      return;
    case 'counterValue':
    case 'sourcedCount':
    case 'personHitpoints':
    case 'personScale':
    case 'fightPoints': {
      const source = numberSourceOf(value);
      // The game writes what it reads over the number as it judges or runs the line.
      params[first] = source === undefined ? value : 0;
      if (source !== undefined)
        params[LIVE_PARAM] = { ...asParams(params[LIVE_PARAM]), [first]: lowerSource(scope, source, where) };
      return;
    }
    case 'landscape':
    case 'stance':
    case 'flag':
    case 'range':
    case 'seconds':
    case 'integer':
    case 'count':
    case 'atLeastOne':
    case 'landscapeSize':
    case 'marker':
    case 'infoLine':
    case 'film':
    case 'overlay':
    case 'counterComparison':
    case 'chance':
    case 'healthShare':
    case 'effectShare':
    case 'effect':
    case 'routeEnd':
    case 'darkness':
    case 'fishCount':
    case 'uiControl':
      params[first] = value;
      return;
    case 'casualtyTally':
    case 'markerStyle':
    case 'removalObjects':
      // A field of these only picks the opcode, which reads none of them.
      throw new Error(`script lower: ${field.name} picks the opcode and is never a parameter`);
    default: {
      const unlowered: never = field.value;
      throw new Error(`script lower: no lowering for ${String(unlowered)}`);
    }
  }
}

const asParams = (value: unknown): Params =>
  typeof value === 'object' && value !== null ? (value as Params) : {};

/** A number source as the game reads it. */
function lowerSource(scope: LineScope, source: NumberSource, where: string): Params {
  return {
    kind: source.kind,
    ...lowerFields(scope, NUMBER_SOURCE_FIELDS[source.kind], source, where, false),
  };
}

/**
 * Writes the building a line stands: the house's name parameter as the look its type, set, variant
 * and stage fields name, and the stage's parameter as the record level that draws that stage.
 */
function lowerBuilding(
  scope: LineScope,
  fields: readonly LineField[],
  line: FieldHolder,
  where: string,
  params: Params,
): void {
  const type = fields.find((field) => field.value === 'building');
  if (type === undefined) return;
  const field = (value: LineValue) => fields.find((each) => each.value === value);
  const stored = (value: LineValue): unknown => {
    const held = field(value);
    return held === undefined ? undefined : storedIn(line, held);
  };
  const variant = stored('buildingVariant');
  const stage = stored('buildingStage');
  const identity: BuildingIdentity = {
    houseType: String(storedIn(line, type)),
    set: String(stored('buildingSet')),
    ...(typeof variant === 'string' ? { variant } : {}),
    stage: typeof stage === 'number' ? stage : FIRST_BUILDING_STAGE,
  };
  const look = scope.building(identity, `${where}.${type.name}`);
  const [name = type.name] = type.into;
  const ref: MissionLookRef = { ref: 'look', ...identity };
  params[name] = ref;
  const [level] = field('buildingStage')?.into ?? [];
  if (level !== undefined) params[level] = look.level;
}

/**
 * The parameters the game reads of a line of `fields`, each field written under the names it stands
 * for; a field the line leaves out reads as its default. Throws `ScriptNotLowered` for an empty field,
 * an id that names nothing or a building the content has no look for.
 */
export function lowerFields(
  scope: LineScope,
  fields: readonly LineField[],
  line: FieldHolder,
  where: string,
  makesPeople: boolean,
): Params {
  const params: Params = {};
  const seatField = fields.find((field) => SEAT_VALUES.has(field.value));
  const ownTribe = (): string | undefined => {
    const stored = seatField === undefined ? undefined : storedIn(line, seatField);
    const seat = stored === THIS_SEAT ? scope.seat : stored;
    return typeof seat === 'number' ? scope.seatTribe(seat) : undefined;
  };
  for (const field of fields)
    lowerField(scope, field, storedIn(line, field), `${where}.${field.name}`, params, ownTribe, makesPeople);
  lowerBuilding(scope, fields, line, where, params);
  return params;
}

/** A typed line of any table, by its fields. */
type AnyLine = Readonly<Record<string, unknown>> & { readonly kind: string };

/**
 * Throws why no pick of `picks` runs `line`, whose stored fields are `fields`: the first field that
 * picks left unfilled, a group that names nothing, else a group of a kind no pick reads.
 */
function refusedPick(
  scope: LineScope,
  fields: readonly LineField[],
  picks: readonly LinePick[],
  line: AnyLine,
  where: string,
): never {
  const picking = fields.filter(
    (field) =>
      picksByKind(field) || picks.some((pick) => field.name in pick.values || field.name in pick.placeKinds),
  );
  for (const field of picking) {
    const value = filled(line[field.name] ?? null, `${where}.${field.name}`);
    if (picksByKind(field) && !NAMED_FORMS.has(value))
      named(scope.groups, String(value), `${where}.${field.name}`);
  }
  const [grouped] = picking.filter(picksByKind);
  const at = grouped === undefined ? where : `${where}.${grouped.name} (${String(line[grouped.name])})`;
  throw new ScriptNotLowered('danglingReference', at);
}

/**
 * A typed line of a table of `fields` and `picks` as the line the game runs: the opcode it picks
 * (`linePick`) with the parameters its fields stand for, the range of an opcode that falls short of it
 * widened, and the parameters the game does not read as the pick lowers them. Throws `ScriptNotLowered`
 * where no pick runs it, for an empty field or an id that names nothing.
 */
export function lowerLine(
  scope: LineScope,
  fields: Readonly<Record<string, readonly LineField[]>>,
  picks: Readonly<Record<string, readonly LinePick[]>>,
  line: AnyLine,
  where: string,
): { readonly opcode: string } & Params {
  const own = picks[line.kind] ?? [];
  const pick =
    linePick(own, line, (id) => scope.groups.get(id)?.kind) ??
    refusedPick(scope, fields[line.kind] ?? [], own, line, where);
  const makesPeople = SPAWN_OPCODES.has(pick.opcode);
  const lowered = lowerFields(scope, pick.fields, line as ConditionLine | ActionLine, where, makesPeople);
  // A line that makes a monster makes it of its species alone, which holds no job.
  const { [JOB_PARAM]: _job, ...speciesAlone } = lowered;
  const params = makesPeople && lowered[SPECIES_PARAM] !== undefined ? speciesAlone : lowered;
  const area = pick.fields.find((field) => field.value === 'area');
  const range = area?.into[1];
  if (pick.ringsShort !== undefined && range !== undefined)
    params[range] = Math.min(Number(params[range]) + pick.ringsShort, INT32_MAX);
  return { opcode: pick.opcode, ...params, ...pick.unreadParams };
}

// The field tables drive the shapes, so each built line is asserted into the union they describe.
/** One condition as the goal the game runs, turned round where the line says `not`. */
export function lowerGoal(scope: LineScope, line: ConditionLine, where: string): MissionGoal {
  const goal = lowerLine(scope, GOAL_FIELDS, GOAL_PICKS, line, where) as MissionGoal;
  return line.not === true ? { ...goal, negated: true } : goal;
}

/** One action as the result the game runs. */
export function lowerResult(scope: LineScope, line: ActionLine, where: string): MissionResult {
  const result = lowerLine(scope, RESULT_FIELDS, RESULT_PICKS, line, where);
  // The mission stores one id for either kind of target; the flag keeps a monster species id apart
  // from an animal tribe id (dragon species 8 and bears tribe 8 share a number).
  if (line.kind === 'turnPeopleIntoAnimals' && line.species !== null && scope.isMonster(line.species))
    result.monster = true;
  const pinned = pinsWhatItMakes(line) ? { ...result, [PINNED_PARAM]: true } : result;
  return (
    line.kind === 'spawnPeople' ? { ...pinned, ...dressedInto(scope, line.into) } : pinned
  ) as MissionResult;
}

/** The look of the people group `into` names, which dresses each person a line or a task puts in it as
 *  it dresses a placed member; nothing for no group or one with no `palettes`. */
export function dressedInto(
  scope: Pick<LineScope, 'groups'>,
  into: string | null,
): { readonly palettes?: string[] } {
  const group = into === null ? undefined : scope.groups.get(into);
  if (group?.kind !== 'people' || group.palettes === undefined || group.palettes.length === 0) return {};
  return { palettes: [...group.palettes] };
}

/**
 * One action as the results the game runs: one, or one for every seat of a rule for each seat the
 * line names as one rule while none of them is run for the line's seat.
 */
export function lowerResults(scope: LineScope, line: ActionLine, where: string): MissionResult[] {
  const anyLine: AnyLine = line;
  const forEachSeat = RESULT_FIELDS[line.kind]
    .filter((field) => field.value === 'rule')
    .map((field) => anyLine[field.name])
    .find((rule): rule is string => typeof rule === 'string' && scope.rules.get(rule) === undefined);
  const copies = forEachSeat === undefined ? undefined : scope.ruleCopies.get(forEachSeat);
  if (forEachSeat === undefined || copies === undefined) return [lowerResult(scope, line, where)];
  return copies.map((index) => {
    const rules = { get: (id: string) => (id === forEachSeat ? index : scope.rules.get(id)) };
    return lowerResult({ ...scope, rules }, line, where);
  });
}

/** Whether a line that makes people names their people, which pins them to it (`figureMembership`): a
 *  person's figure, or the people of a vehicle and its captain. */
function pinsWhatItMakes(line: ActionLine): boolean {
  switch (line.kind) {
    case 'spawnPeople':
      return line.figure !== null && figureMembership(line.figure) === 'pinned';
    case 'spawnVehicle':
      return line.tribe !== undefined;
    default:
      return false;
  }
}
