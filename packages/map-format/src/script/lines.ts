import {
  Amount,
  ANIMAL_AGES,
  AssetId,
  CAMPAIGN_FILM_SLOTS,
  ChestType,
  COUNTER_COMPARISONS,
  COUNTER_OPERATIONS,
  ContentName,
  Count,
  FightExperiencePoints,
  FULL_DARKNESS_PCT,
  type GoalModifiers,
  HEALTH_COMPARISONS,
  HOUSE_LANDSCAPE_OVERLAY_SLOTS,
  INFO_COUNT_ENEMIES,
  Int32,
  type LiveParams,
  LOGIC_SOUND_NAMES,
  MAP_WEATHER_DENSITY_FULL,
  MAX_FISH_PER_SWARM,
  MEMBER_QUANTIFIERS,
  MISSION_GOALS,
  MISSION_GUI_MARKERS,
  MISSION_INFO_LINES,
  MISSION_PARAMS,
  MISSION_QUESTION_MAX_ANSWERS,
  MISSION_RESULTS,
  MISSION_WEATHER_DENSITY_SCALE,
  type MissionGoal,
  type MissionGoalName,
  type MissionParamKind,
  type MissionResult,
  type MissionResultName,
  type NameOf,
  type OpcodeRow,
  type ParamsOf,
  PlacedHitpoints,
  PlacedScalePct,
  RESULTS_NOT_RUN,
  type ResultNotRun,
  ROUTE_ENDS,
  type RowOf,
  SCRIPT_EFFECTS,
  Seat,
  Stance,
  SubMapId,
  UI_CONTROLS,
} from '@open-northland/data';
import { z } from 'zod';
import {
  AreaId,
  ButtonId,
  CampaignPair,
  CounterRef,
  GroupId,
  PageId,
  PointId,
  QuestionId,
  RouteId,
  RuleId,
  SignalId,
  SquareId,
  seatOr,
  TextId,
  TributeId,
} from '../ids.js';
import { MapMusicChoice } from '../meta.js';
import { TintColour } from '../tint.js';
import { BuildingStage, FIRST_BUILDING_STAGE } from './building.js';
import type { Group } from './document.js';
import { Figure, Identity } from './identity.js';
import { ACTION_KINDS, CONDITION_KINDS } from './line-kinds.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  type MaskTable,
  maskName,
  maskNameList,
  PERSON_TRAITS,
} from './masks.js';
import {
  GROUP_KINDS,
  NUMBER_SOURCE_FIELDS,
  NumberSource,
  numberSourceOf,
  SourcedCount,
  SourcedInt,
} from './numbers.js';
import { RuleSeat, THIS_SEAT } from './seats.js';

/** What a counting info line counts at rest: the units of the seat that reads the line, as the
 *  original counts. */
export const COUNTED_OWN = 'own';
/** What a counting info line counts in place of its reader's own units: those of the seats at enemy
 *  stance with the reader. */
export const COUNTED_ENEMIES = INFO_COUNT_ENEMIES;

/** The largest size a landscape object is placed at: the format's own bound, above every size in use. */
export const LANDSCAPE_SIZE_MAX = 255;
/** The density the game reads as full, on the scale of the start table's weather: a larger one falls
 *  just as thick. */
export const WEATHER_DENSITY_MAX = MAP_WEATHER_DENSITY_FULL;
/** The grain of a line's density: the game's weather action reads whole hundredths of the full one. */
export const WEATHER_DENSITY_STEP = MISSION_WEATHER_DENSITY_SCALE;
/** What a weather line lets fall. */
const LINE_WEATHERS = ['rain', 'snow'] as const;
export type LineWeather = (typeof LINE_WEATHERS)[number];
/** What a casualty count tallies: the seat's people who died, its soldiers who died, or the people it
 *  killed. */
export const CASUALTY_TALLIES = ['peopleLost', 'soldiersLost', 'peopleKilled'] as const;
/** From when a casualty count tallies: the start of the match, or its rule's last switch on. */
const CASUALTY_SINCE = ['start', 'activation'] as const;
/** How a rule's music plays: over and over from then on, or once before the music the seat heard
 *  before plays on. */
const MUSIC_PLAYS = ['loop', 'once'] as const;
/** The most a chance condition holds with, in percent. */
export const CHANCE_MAX_PCT = 100;
/** The whole of a unit's hit points, in percent: the most a health condition asks for, and the most a
 *  hit point line counts in `percent`. */
export const HEALTH_SHARE_MAX_PCT = 100;
/** The whole of a group, in percent: a line that reaches this share of it reaches every member without
 *  a draw. */
export const SHARE_WHOLE_PCT = 100;
/** How a line counts the hit points it takes, gives or sets: in points, or in percent of each target's
 *  full hit points. */
export const HITPOINT_UNITS = ['points', 'percent'] as const;
export type HitpointUnit = (typeof HITPOINT_UNITS)[number];
/** The field each kind with a `hitpointUnit` counts its hit points in: in `percent` it holds
 *  {@link HITPOINT_PERCENT_MIN}..{@link HEALTH_SHARE_MAX_PCT}, in points its value's own bounds. */
export const HITPOINT_QUANTITIES: Readonly<Record<string, string>> = {
  damageBuildingsInArea: 'amount',
  damagePeopleInArea: 'amount',
  healPeopleInAreaBy: 'amount',
  damagePeople: 'amount',
  healPeople: 'amount',
  repairBuildings: 'amount',
  setBuildingHitpoints: 'value',
  setVehicleHitpoints: 'value',
};
const PERCENT_UNIT: HitpointUnit = 'percent';
/** The least a hit point line counts in percent: some of each target's pool. */
export const HITPOINT_PERCENT_MIN = 1;
/** What the reader says of a hit point quantity in percent outside its bounds. */
const PERCENT_REFUSAL = `counts in percent from ${HITPOINT_PERCENT_MIN} to ${HEALTH_SHARE_MAX_PCT}`;
/** What the reader says of a random time whose fewest seconds pass its most. */
const MIN_SECONDS_REFUSAL = 'is more than the seconds the time draws up to';
/** The fewest seconds of a random time that draws as the original does, from half its seconds. */
export const HALF_TIME_MIN_SECONDS = 0;
/** What refuses a field the line's opcode does not read. */
const IGNORED_REFUSAL = 'is not read by the opcode this line runs as';
/** Full swarms one fish line adds at most. Format design value. */
const FISH_LINE_SWARMS = 10;
/** The most fish one line adds. */
export const FISH_PER_LINE_MAX = FISH_LINE_SWARMS * MAX_FISH_PER_SWARM;
/** The sight a seat's eyes see with when no line limits it: each its own. */
export const NORMAL_SIGHT = 'normal';
/** How a ring of markers looks. */
const MARKER_STYLES = ['plain', 'magicCircle', 'fireCircle'] as const;
export type MarkerStyle = (typeof MARKER_STYLES)[number];
/** The landscape objects a removal in an area takes: every object, or the objects of one kind. */
const REMOVAL_OBJECTS = ['all', 'blockers', 'waves', 'smoke', 'fogAndWaterfalls', 'fireAndSmoke'] as const;

/**
 * The named group of each kind that stands for every unit of that kind never given a group, of every
 * player: the game's group number 0, which every line that reads a group compares as any other number.
 */
export const UNTAGGED_GROUPS = {
  people: 'untaggedPeople',
  vehicles: 'untaggedVehicles',
  buildings: 'untaggedBuildings',
  animals: 'untaggedAnimals',
} as const satisfies Readonly<Record<Group['kind'], string>>;
export type UntaggedGroup = (typeof UNTAGGED_GROUPS)[Group['kind']];
const UNTAGGED_KINDS: ReadonlyMap<unknown, Group['kind']> = new Map(
  GROUP_KINDS.map((kind) => [UNTAGGED_GROUPS[kind], kind]),
);

/** The kind of group `value` names as never given one, or undefined for any other value. */
export function untaggedKind(value: unknown): Group['kind'] | undefined {
  return UNTAGGED_KINDS.get(value);
}

/** A group a line reads, or the untagged of a kind; the references check holds either to the kinds
 *  its field takes, as for any group id. */
const ReadGroup = z.union([
  GroupId,
  z.enum([
    UNTAGGED_GROUPS.people,
    UNTAGGED_GROUPS.vehicles,
    UNTAGGED_GROUPS.buildings,
    UNTAGGED_GROUPS.animals,
  ]),
]);
/** The group a line gives what it makes or marks, or `none`: it gives no group and takes any away. */
const NewGroup = z.union([GroupId, z.literal('none')]);
/** As `NewGroup`, or `keep`: what a count goal counts keeps the groups it has. */
const NewGroupOrKeep = z.union([GroupId, z.literal('none'), z.literal('keep')]);

/** What a typed line's field holds, by the name its field table gives it; every field is also null
 *  while unfilled. */
export const LINE_VALUES = {
  /** A seat, as each of the three: in a rule for each seat also `thisPlayer`, the rule's own seat. */
  seat: RuleSeat,
  /** A seat; `wild` is script player 20, the owner of wild animals. */
  wildSeat: z.union([seatOr('wild'), z.literal(THIS_SEAT)]),
  /** A seat; `every` is script player 20, every existing player. */
  everySeat: z.union([seatOr('every'), z.literal(THIS_SEAT)]),
  /** Whose units a counting info line counts: one seat's, its reader's own or its reader's enemies'. */
  countedSeat: z.union([Seat, z.literal(COUNTED_OWN), z.literal(COUNTED_ENEMIES), z.literal(THIS_SEAT)]),
  /** A civilization, monster or animal species. */
  tribe: ContentName,
  /** A monster or a person of a people, which the line's seat gives where the figure names none. */
  figure: Figure,
  /** A person of whatever people. */
  identity: Identity,
  vehicleType: ContentName,
  good: ContentName,
  houseType: ContentName,
  /** The house type of a building the line stands, which its set, variant and stage fields complete. */
  building: ContentName,
  buildingSet: ContentName,
  buildingVariant: ContentName,
  buildingStage: BuildingStage,
  /** A `[GfxLandscape]` EditName. */
  landscape: ContentName,
  /** The `randompalette.ini` recipes a person is dressed in, laid in order; none is his own look. */
  palettes: z.array(ContentName),
  point: PointId,
  /** Where a marker points, or `clear`: the marker is taken away. */
  pointOrClear: z.union([PointId, z.literal('clear')]),
  /** Where a chest drops, or `anywhere`: on a free node the game draws over the whole map. */
  pointOrAnywhere: z.union([PointId, z.literal('anywhere')]),
  /** Where a sound comes from, or `everywhere`: it sounds alike wherever the view stands. */
  pointOrEverywhere: z.union([PointId, z.literal('everywhere')]),
  area: AreaId,
  /** An area, or `wholeMap`: the whole map, the one way a reveal covers everything. */
  areaOrWholeMap: z.union([AreaId, z.literal('wholeMap')]),
  square: SquareId,
  route: RouteId,
  /** Where a group is sent: to a point, or along a route. */
  pointOrRoute: z.union([PointId, RouteId]),
  /** What a group does at the end of the route it was sent along. */
  routeEnd: z.enum(ROUTE_ENDS),
  movedPlace: z.union([PointId, AreaId]),
  /** Hexes. */
  range: Count,
  /** The most hexes a seat's eyes see, or `normal`: each eye sees as far as its own sight. */
  sightRange: z.union([Count, z.literal(NORMAL_SIGHT)]),
  seconds: Count,
  /** The fewest seconds a random time draws, or {@link HALF_TIME_MIN_SECONDS}: it draws from half of
   *  its seconds. */
  minSeconds: Count,
  people: ReadGroup,
  vehicles: ReadGroup,
  buildings: ReadGroup,
  animals: ReadGroup,
  newPeople: NewGroup,
  newPeopleOrKeep: NewGroupOrKeep,
  newVehicles: NewGroup,
  newVehiclesOrKeep: NewGroupOrKeep,
  newBuildings: NewGroup,
  newBuildingsOrKeep: NewGroupOrKeep,
  newAnimals: NewGroup,
  /** The buildings a line spares, or `none`: it spares none. */
  buildingsOrNone: z.union([ReadGroup, z.literal('none')]),
  /** A group of a kind its field takes (`LineField.groups`), or the untagged of such a kind; the kind
   *  picks the opcode. */
  group: ReadGroup,
  namedGroup: GroupId,
  rule: RuleId,
  /** Rules a line draws among, each once ("Validation" stage 5). */
  rules: z.array(RuleId).min(1),
  counter: CounterRef,
  /** A counter's value, or what a line sets one to or changes one by: either sign, or read from the map. */
  counterValue: SourcedInt,
  counterComparison: z.enum(COUNTER_COMPARISONS),
  counterOperation: z.enum(COUNTER_OPERATIONS),
  text: TextId,
  /** A text, or `none`: the line shows no such text. */
  textOrNone: z.union([TextId, z.literal('none')]),
  page: PageId,
  tribute: TributeId,
  button: ButtonId,
  question: QuestionId,
  /** An answer to a question by its place among the question's answers, counted from 1. */
  questionAnswer: z.number().int().min(1).max(MISSION_QUESTION_MAX_ANSWERS),
  signal: SignalId,
  /** A sub-map of this map, or a separate map. */
  map: z.union([SubMapId, CampaignPair]),
  separateMap: CampaignPair,
  stance: Stance,
  /** A person's behavior traits; none is an empty list. */
  personTraits: maskNameList(PERSON_TRAITS),
  /** An animal's own flags; none is an empty list. */
  animalTraits: maskNameList(ANIMAL_TRAITS),
  /** The rewards a chest draws from. */
  chestContents: maskNameList(CHEST_CONTENTS),
  /** One bit of a building's behavior. */
  buildingTrait: maskName(BUILDING_TRAITS),
  flag: z.boolean(),
  /** A number the game only prints or passes on, of either sign. */
  integer: Int32,
  /** How many, how much, or a row of a table of the game or the data pack, from 0. */
  count: Count,
  /** How many a line makes, adds or takes, or where that is read from. */
  sourcedCount: SourcedCount,
  /** How many a condition asks for: at least one. */
  atLeastOne: Amount,
  /** The most a line takes, or `all`. */
  limit: z.union([Amount, z.literal('all')]),
  weather: z.enum(LINE_WEATHERS),
  casualtyTally: z.enum(CASUALTY_TALLIES),
  casualtySince: z.enum(CASUALTY_SINCE),
  markerStyle: z.enum(MARKER_STYLES),
  removalObjects: z.enum(REMOVAL_OBJECTS),
  /** A weather density from none to the full one, in steps of a hundredth; 0 clears the weather. */
  density: z.number().int().min(0).max(WEATHER_DENSITY_MAX).multipleOf(WEATHER_DENSITY_STEP),
  /** The size a landscape object is placed at; 0 clears the point. */
  landscapeSize: z.number().int().min(0).max(LANDSCAPE_SIZE_MAX),
  /** A screen marker slot. */
  marker: z
    .number()
    .int()
    .min(0)
    .max(MISSION_GUI_MARKERS - 1),
  /** An info line, from the top. */
  infoLine: z
    .number()
    .int()
    .min(0)
    .max(MISSION_INFO_LINES - 1),
  /** A logic sound of the data pack's sound bank, by name, or `{ recording }`: an `audio/ogg` asset of
   *  the map, as music names one. */
  sound: z.union([z.enum(LOGIC_SOUND_NAMES), z.strictObject({ recording: AssetId })]),
  /** Music as the map's listing names it, or `mapMusic`: the music the map or sub-map lists again. */
  music: z.union([MapMusicChoice, z.literal('mapMusic')]),
  musicPlay: z.enum(MUSIC_PLAYS),
  /** A control of the game's interface, by name. */
  uiControl: z.enum(UI_CONTROLS),
  /** An effect applied to living bodies by a rule. */
  effect: z.enum(SCRIPT_EFFECTS),
  /** A film of the map's own assets. */
  mapFilm: AssetId,
  /** A film of the map's campaign, by its number. */
  film: z
    .number()
    .int()
    .min(0)
    .max(CAMPAIGN_FILM_SLOTS - 1),
  /** An overlay slot of a house's graphics. */
  overlay: z
    .number()
    .int()
    .min(0)
    .max(HOUSE_LANDSCAPE_OVERLAY_SLOTS - 1),
  /** The colour the ground is multiplied by; the neutral one takes the tint off. */
  tint: TintColour,
  animalAge: z.enum(ANIMAL_AGES),
  chestType: ChestType,
  /** A person's own hit point pool, the bounds a placed person's takes, or where it is read from. */
  personHitpoints: z.union([PlacedHitpoints, NumberSource]),
  /** A person's drawn size in percent of his look's, the bounds a placed person's takes, or where it
   *  is read from; full size gives him his look's own back. */
  personScale: z.union([PlacedScalePct, NumberSource]),
  /** Points of a person's fight experience, the bounds a placed person's `fight` track takes, or where
   *  they are read from. */
  fightPoints: z.union([FightExperiencePoints, NumberSource]),
  /** A chance in percent that something happens, from some to certain. */
  chance: z.number().int().min(1).max(CHANCE_MAX_PCT),
  /** A share of a unit's full hit points, in percent. */
  healthShare: z.number().int().min(1).max(HEALTH_SHARE_MAX_PCT),
  healthComparison: z.enum(HEALTH_COMPARISONS),
  memberQuantifier: z.enum(MEMBER_QUANTIFIERS),
  /** A share of a full effect, in percent (1..100). */
  effectShare: z.number().int().min(1).max(HEALTH_SHARE_MAX_PCT),
  /** The share of a group's members a line reaches, in percent, each member drawn alone; the whole
   *  group draws nothing. */
  share: z.number().int().min(1).max(SHARE_WHOLE_PCT),
  /** How far the world's light falls toward a full night, in percent; 0 is the map's own light. */
  darkness: z.number().int().min(0).max(FULL_DARKNESS_PCT),
  hitpointUnit: z.enum(HITPOINT_UNITS),
  /** Fish a line adds to the water of an area. */
  fishCount: z.number().int().min(1).max(FISH_PER_LINE_MAX),
} satisfies Record<string, z.ZodType>;
export type LineValue = keyof typeof LINE_VALUES;

/** The values a field of each closed choice holds, in order. */
export const LINE_CHOICES = {
  weather: LINE_WEATHERS,
  casualtyTally: CASUALTY_TALLIES,
  casualtySince: CASUALTY_SINCE,
  musicPlay: MUSIC_PLAYS,
  counterComparison: COUNTER_COMPARISONS,
  counterOperation: COUNTER_OPERATIONS,
  healthComparison: HEALTH_COMPARISONS,
  memberQuantifier: MEMBER_QUANTIFIERS,
  hitpointUnit: HITPOINT_UNITS,
  markerStyle: MARKER_STYLES,
  removalObjects: REMOVAL_OBJECTS,
  routeEnd: ROUTE_ENDS,
} as const satisfies Partial<Record<LineValue, readonly string[]>>;

/** The table a list of names of a mask's bits is read by. */
export const LINE_MASKS = {
  personTraits: PERSON_TRAITS,
  animalTraits: ANIMAL_TRAITS,
  chestContents: CHEST_CONTENTS,
} as const satisfies Partial<Record<LineValue, MaskTable>>;

/** A kind of group a field names. */
type GroupKind = Group['kind'];

/** What a field names by id, by the value it holds: a place, a group of a kind or of the kinds its
 *  field takes (`group`), or a rule, counter, text, page, tribute, button, signal or sub-map. A list of rules
 *  names each of its rules. */
export type LineTarget =
  | 'place'
  | GroupKind
  | 'group'
  | 'rule'
  | 'counter'
  | 'text'
  | 'page'
  | 'tribute'
  | 'button'
  | 'question'
  | 'signal'
  | 'subMap';

/** The ids a line names a thing of its map by. */
type NamedId =
  | PointId
  | AreaId
  | SquareId
  | RouteId
  | GroupId
  | RuleId
  | CounterRef
  | TextId
  | PageId
  | TributeId
  | ButtonId
  | QuestionId
  | SignalId
  | SubMapId;
type Entry<T> = T extends readonly (infer Item)[] ? Item : T;
/** The values that hold such an id, alone or in a list. */
type NamingValue = {
  [Value in LineValue]: Extract<Entry<StoredValue<Value>>, NamedId> extends never ? never : Value;
}[LineValue];

const TARGETS = {
  point: 'place',
  pointOrClear: 'place',
  pointOrAnywhere: 'place',
  pointOrEverywhere: 'place',
  area: 'place',
  areaOrWholeMap: 'place',
  square: 'place',
  route: 'place',
  pointOrRoute: 'place',
  movedPlace: 'place',
  people: 'people',
  vehicles: 'vehicles',
  buildings: 'buildings',
  animals: 'animals',
  newPeople: 'people',
  newPeopleOrKeep: 'people',
  newVehicles: 'vehicles',
  newVehiclesOrKeep: 'vehicles',
  newBuildings: 'buildings',
  newBuildingsOrKeep: 'buildings',
  newAnimals: 'animals',
  buildingsOrNone: 'buildings',
  group: 'group',
  namedGroup: 'group',
  rule: 'rule',
  rules: 'rule',
  counter: 'counter',
  text: 'text',
  textOrNone: 'text',
  page: 'page',
  tribute: 'tribute',
  button: 'button',
  question: 'question',
  signal: 'signal',
  map: 'subMap',
} as const satisfies Readonly<Record<NamingValue, LineTarget>>;
/** What the fields of each value name; the other values name nothing by id. */
export const LINE_TARGETS: typeof TARGETS & {
  readonly [Value in Exclude<LineValue, NamingValue>]?: undefined;
} = TARGETS;

/** The values a reference field holds in place of an id. */
export const NAMED_FORMS: ReadonlySet<unknown> = new Set([
  ...GROUP_KINDS.map((kind) => UNTAGGED_GROUPS[kind]),
  'none',
  'keep',
  'wholeMap',
  'clear',
  'anywhere',
  'everywhere',
]);
/** The line values that hold a seat. */
export const SEAT_VALUES: ReadonlySet<LineValue> = new Set(['seat', 'wildSeat', 'everySeat', 'countedSeat']);
/** The field value of a time condition. */
const TIME: LineValue = 'seconds';

/** What a filled field of `Value` holds. */
export type StoredValue<Value extends LineValue> = z.output<(typeof LINE_VALUES)[Value]>;

/** A stored field: its name and what it holds. */
interface FieldSpec {
  readonly field: string;
  readonly value: LineValue;
  /** What the field reads as when the line leaves it out. */
  readonly default?: unknown;
  /** The line may leave the field out, which then holds nothing. */
  readonly optional?: true;
}
/** A parameter of the original's row the game does not read: no field stores it, and a line lowers it
 *  as `lowered`. */
interface UnreadSpec {
  readonly lowered: unknown;
}

/** The parameter kinds without a field of their own: the two that only ever come as a pair, a line's
 *  second seat, which every opcode names by its role, and a house's name, which its one opcode stores
 *  as a building's identity. */
type UnnamedKind = 'campaignId' | 'mapId' | 'otherPlayer' | 'houseName';

/** Each parameter kind's field, where neither a pair nor an override of the opcode applies. */
const KIND_FIELDS = {
  player: { field: 'seat', value: 'seat' },
  tribeName: { field: 'tribe', value: 'tribe' },
  jobName: { field: 'identity', value: 'identity' },
  vehicleTypeName: { field: 'vehicleType', value: 'vehicleType' },
  goodName: { field: 'good', value: 'good' },
  houseTypeName: { field: 'houseType', value: 'houseType' },
  landscapeName: { field: 'object', value: 'landscape' },
  point: { field: 'point', value: 'point' },
  range: { field: 'range', value: 'range' },
  humanId: { field: 'people', value: 'people' },
  otherHumanId: { field: 'otherGroup', value: 'people' },
  vehicleId: { field: 'vehicles', value: 'vehicles' },
  otherVehicleId: { field: 'otherGroup', value: 'vehicles' },
  objectId: { field: 'buildings', value: 'buildings' },
  missionIndex: { field: 'rule', value: 'rule' },
  stringId: { field: 'text', value: 'text' },
  cutsceneId: { field: 'page', value: 'page' },
  tributeSlot: { field: 'tribute', value: 'tribute' },
  externalFlag: { field: 'signal', value: 'signal' },
  diplomacyName: { field: 'stance', value: 'stance' },
  behaviourFlags: { field: 'behavior', value: 'personTraits' },
  builtFlag: { field: 'built', value: 'flag' },
  captainFlag: { field: 'withCaptain', value: 'flag' },
  /** Whether the page becomes the mission book's current page. */
  replayFlag: { field: 'current', value: 'flag' },
  flag: { field: 'flag', value: 'flag' },
  seconds: { field: 'seconds', value: 'seconds' },
  amount: { field: 'amount', value: 'count' },
  level: { field: 'level', value: 'count' },
  soundId: { field: 'sound', value: 'sound' },
  index: { field: 'index', value: 'integer' },
  extra: { field: 'extra', value: 'integer' },
} as const satisfies Record<Exclude<MissionParamKind, UnnamedKind>, FieldSpec>;

/** Two adjacent parameters that one field stands for, in every opcode that gives the first of them
 *  no role of its own. */
const PAIR_FIELDS = {
  'tribeName+jobName': { field: 'figure', value: 'figure' },
  'point+range': { field: 'area', value: 'area' },
  'campaignId+mapId': { field: 'map', value: 'map' },
} as const satisfies Record<string, FieldSpec>;

type OpcodeTables = readonly [...typeof MISSION_GOALS, ...typeof MISSION_RESULTS];
type OpcodeName = NameOf<OpcodeTables>;
type ParamKinds = readonly MissionParamKind[];

/** What an override may name in parameters `P`: one kind, or two adjacent kinds as `first+second`. */
type Slot<P extends ParamKinds> = P extends readonly [
  infer A extends MissionParamKind,
  ...infer Rest extends ParamKinds,
]
  ?
      | A
      | (Rest extends readonly [infer B extends MissionParamKind, ...ParamKinds] ? `${A}+${B}` : never)
      | Slot<Rest>
  : never;

type Overrides = {
  readonly [Op in OpcodeName]?: {
    readonly [S in Slot<ParamsOf<RowOf<OpcodeTables, Op>>>]?: FieldSpec | UnreadSpec | readonly FieldSpec[];
  };
};

/** The group of a kind of several kinds of group, as each of its opcodes reads it: the group's kind
 *  picks the opcode. */
const GROUP = {
  people: { field: 'group', value: 'people' },
  vehicles: { field: 'group', value: 'vehicles' },
  buildings: { field: 'group', value: 'buildings' },
  animals: { field: 'group', value: 'animals' },
} as const;
/** Where a group is sent, as the opcodes that send it to a point read it: the kind of place picks the
 *  opcode. */
const SENT_TO_POINT = { field: 'destination', value: 'point' } as const;
/** The second group of a kind that reads two, where its opcode reads no second group of that kind. */
const OTHER_GROUP = {
  people: { field: 'otherGroup', value: 'people' },
  buildings: { field: 'otherGroup', value: 'buildings' },
} as const;
/** The group a line puts what it makes, counts or names into. */
const INTO_PEOPLE = { field: 'into', value: 'newPeople' } as const;
const INTO_VEHICLES = { field: 'into', value: 'newVehicles' } as const;
const INTO_BUILDINGS = { field: 'into', value: 'newBuildings' } as const;
const WILD_SEAT = { field: 'seat', value: 'wildSeat' } as const;
const EVERY_SEAT = { field: 'seat', value: 'everySeat' } as const;
/** The seat a stance, a tribute or a handover goes from, and the one it goes to. */
const FROM = { field: 'from', value: 'seat' } as const;
const TO = { field: 'to', value: 'seat' } as const;
const SEAT_PAIR = { player: FROM, otherPlayer: TO } as const;
/** How many heads or things a counting line asks for or makes. */
const COUNT = { field: 'count', value: 'count' } as const;
/** How many people or goods a line makes, adds or takes, which the line may read from the map. */
const SOURCED_COUNT = { field: 'count', value: 'sourcedCount' } as const;
const SOURCED_AMOUNT = { field: 'amount', value: 'sourcedCount' } as const;
/** An animal species, which the original's row holds under its tribe kind. */
const SPECIES = { field: 'species', value: 'tribe' } as const;
/** A count a condition waits for, where the original needs one match even when asked for none. */
const AT_LEAST_ONE = { field: 'count', value: 'atLeastOne' } as const;
const INFO_LINE = { field: 'infoLine', value: 'infoLine' } as const;
/** The formatter's second argument after the live count, printed where the text has a second `%d`. */
const SECOND_NUMBER = { field: 'secondNumber', value: 'integer' } as const;
const BEHAVIOUR = { field: 'behavior', value: 'personTraits' } as const;
/** Whether the behaviour a line names is in force once it ran; false takes it off. */
const ACTIVE = { field: 'active', value: 'flag' } as const;
/** Whether a line's markers stand once it ran; false takes them away. */
const PLACED = { field: 'placed', value: 'flag' } as const;
const TINT = { field: 'tint', value: 'tint' } as const;
/** The reward categories a chest draws from (`CHEST_CONTENTS`). */
const CHEST_FIELD = { field: 'chestContents', value: 'chestContents' } as const;
const STEP = { field: 'step', value: 'count' } as const;
const HITPOINTS = { field: 'amount', value: 'count' } as const;
/** Whether the goods go to the seat's houses first; the line's `seat` matters only then. */
const HOUSES_FIRST = { field: 'housesFirst', value: 'flag' } as const;
const SEPARATE_MAP = { field: 'map', value: 'separateMap' } as const;
/** A building's look as the fields of `buildingIdentity`, which together stand for the house's name. */
const BUILDING_LOOK = [
  { field: 'houseType', value: 'building' },
  { field: 'set', value: 'buildingSet' },
  { field: 'variant', value: 'buildingVariant', optional: true },
] as const;
/** The stage of a building's look, which lowers to the record level that draws it. */
const BUILDING_STAGE = { field: 'stage', value: 'buildingStage', default: FIRST_BUILDING_STAGE } as const;

/**
 * Opcodes that use a generic parameter kind for something else, and so store it renamed, retyped or
 * merged; goals first, each table in its order. An override names an opcode and a parameter of its
 * row, or the compiler refuses it.
 */
const LINE_OVERRIDES = {
  BuildVehicles: { amount: AT_LEAST_ONE, vehicleId: { field: 'into', value: 'newVehiclesOrKeep' } },
  BuildHumans: { amount: AT_LEAST_ONE, humanId: { field: 'into', value: 'newPeopleOrKeep' } },
  BuildHouses: { amount: AT_LEAST_ONE, objectId: { field: 'into', value: 'newBuildingsOrKeep' } },
  GoodsInVehicles: { vehicleId: GROUP.vehicles },
  GoodsInHouses: { objectId: GROUP.buildings },
  FindHumans: { humanId: GROUP.people },
  FindVehicles: { vehicleId: GROUP.vehicles },
  FindHouses: { objectId: GROUP.buildings },
  FindPosByHumans: { humanId: GROUP.people },
  FindPosByVehicles: { vehicleId: GROUP.vehicles },
  FindHumansByHumans: { humanId: GROUP.people },
  FindHumansByVehicles: { vehicleId: GROUP.vehicles, humanId: OTHER_GROUP.people },
  FindVehiclesByVehicles: { vehicleId: GROUP.vehicles },
  FindHousesByHumans: { humanId: GROUP.people, objectId: OTHER_GROUP.buildings },
  FindHousesByVehicles: { vehicleId: GROUP.vehicles, objectId: OTHER_GROUP.buildings },
  HumansDied: { humanId: GROUP.people },
  VehiclesDied: { vehicleId: GROUP.vehicles },
  HousesDied: { objectId: GROUP.buildings },
  HumansWithHome: { amount: AT_LEAST_ONE },
  NumberOfSoldiers: { amount: AT_LEAST_ONE },
  Population: { amount: AT_LEAST_ONE },
  AnimalsDied: { objectId: GROUP.animals },
  /** The original reads the victim first. */
  PlayerAttackedByPlayer: {
    otherPlayer: { field: 'victim', value: 'seat' },
    player: { field: 'attacker', value: 'seat' },
  },
  DiplomacyState: SEAT_PAIR,
  PlayerSeen: {
    player: { field: 'seer', value: 'seat' },
    otherPlayer: { field: 'seen', value: 'seat' },
  },
  SoldiersDied: { amount: COUNT },
  NumberOfHumansDied: { amount: COUNT },
  NumberOfHumansKilled: { amount: COUNT },
  NumberOfGoodsTraded: { otherPlayer: FROM },
  NumberOfSoldiersNearPos: { amount: COUNT },
  NumberOfCivilainsNearPos: { amount: COUNT },
  NumberOfHousesInArea: { amount: COUNT },
  NumberOfVehiclesInArea: { amount: COUNT },
  FindAnimals: { objectId: GROUP.animals },
  HumanAttachedToWorkHouse: { amount: AT_LEAST_ONE },
  CheckNumberOfWildAnimals: { tribeName: SPECIES, amount: AT_LEAST_ONE },
  NumberOfAnimals: { player: WILD_SEAT, tribeName: SPECIES, amount: AT_LEAST_ONE },
  NumberOfAnimalsInArea: { player: WILD_SEAT, tribeName: SPECIES, amount: AT_LEAST_ONE },

  SetHuman: { humanId: INTO_PEOPLE },
  SetVehicle: {
    /** The people whose vehicle it is; absent for the people of the line's seat. */
    tribeName: { field: 'tribe', value: 'tribe', optional: true },
    vehicleId: INTO_VEHICLES,
  },
  SetHouse: { houseName: BUILDING_LOOK, level: BUILDING_STAGE, objectId: INTO_BUILDINGS },
  SetLandscape: {
    level: { field: 'size', value: 'landscapeSize' },
    flag: { field: 'force', value: 'flag' },
  },
  RemoveHumans: { humanId: GROUP.people },
  RemoveVehicles: { vehicleId: GROUP.vehicles },
  RemoveHouses: { objectId: GROUP.buildings },
  AllowMap: { 'campaignId+mapId': SEPARATE_MAP },
  ExploreArea: { 'point+range': { field: 'area', value: 'areaOrWholeMap' } },
  SetExternalFlag: { flag: { field: 'raised', value: 'flag' } },
  SetDiplomacy: SEAT_PAIR,
  ChangeHumanPlayerId: { humanId: GROUP.people, player: TO },
  ChangePlayerPlayerId: SEAT_PAIR,
  SendHuman: { humanId: GROUP.people, point: SENT_TO_POINT },
  SendVehicle: { vehicleId: GROUP.vehicles, point: SENT_TO_POINT },
  CreateTribute: SEAT_PAIR,
  AddGoodsToHouses: { objectId: GROUP.buildings, amount: SOURCED_AMOUNT },
  ChangeVehiclesPlayerId: { vehicleId: GROUP.vehicles, player: TO },
  ChangeHousesPlayerId: { objectId: GROUP.buildings, player: TO },
  AddGoodsToVehicle: { vehicleId: GROUP.vehicles, amount: SOURCED_AMOUNT },
  AddGoodsToAnyStock: { amount: SOURCED_AMOUNT },
  ChangePlayerIdInArea: SEAT_PAIR,
  SetVisible: { flag: { field: 'visible', value: 'flag' } },
  SetImportHumanFlag: { flag: ACTIVE },
  SetDiplomacyNotChangeableFlag: {
    player: { field: 'a', value: 'seat' },
    otherPlayer: { field: 'b', value: 'seat' },
    flag: { field: 'locked', value: 'flag' },
  },
  '1 Open/0 CloseWallGate': { flag: { field: 'open', value: 'flag' } },
  'Mission quit and play video': { amount: { field: 'film', value: 'film' } },
  SetPlayerBehaviourFlag: { amount: BEHAVIOUR, flag: ACTIVE },
  SetHumanBehaviourFlag: { amount: BEHAVIOUR, flag: ACTIVE },
  SetRandomChestOnRandomPos: { amount: CHEST_FIELD },
  SetAnimal: {
    player: WILD_SEAT,
    tribeName: SPECIES,
    /** The original's row holds the animal's age as the job an animal of that age holds. */
    jobName: { field: 'age', value: 'animalAge' },
    objectId: { field: 'into', value: 'newAnimals' },
    behaviourFlags: { field: 'behavior', value: 'animalTraits' },
  },
  RemoveAnimals: { objectId: GROUP.animals },
  ChangeHumanObjectIdInArea: { humanId: INTO_PEOPLE },
  SetGuiMarker: {
    objectId: { field: 'marker', value: 'marker' },
    point: { field: 'point', value: 'pointOrClear' },
  },
  SetWeather: {
    'point+range': { field: 'square', value: 'square' },
    flag: { field: 'weather', value: 'weather' },
    amount: { field: 'density', value: 'density' },
  },
  /** The game reads no flag: the group alone decides whether the person is selected too. */
  SelectHuman: { flag: { lowered: false } },
  AddGoodsToMapArea: { amount: SOURCED_AMOUNT, flag: HOUSES_FIRST },
  RemoveGoodsFromMapArea: { amount: SOURCED_AMOUNT, flag: HOUSES_FIRST },
  ChangeMissionIdOfHumanInRange: { humanId: INTO_PEOPLE },
  ChangeMissionIdOfPlayer: { humanId: INTO_PEOPLE },
  SetVertexColor: { amount: TINT },
  MoveUnitsInArea: { 'index+extra': { field: 'destination', value: 'point' } },
  SetHouseExtensionLevel: { amount: { field: 'level', value: 'count' } },
  InfoClear: { player: EVERY_SEAT, index: INFO_LINE },
  InfoShowString: { player: EVERY_SEAT, index: INFO_LINE },
  InfoCountGoodsInArea: { player: EVERY_SEAT, index: INFO_LINE, extra: SECOND_NUMBER },
  InfoCountHousesInArea: { player: EVERY_SEAT, index: INFO_LINE, extra: SECOND_NUMBER },
  InfoCountHumenInArea: { player: EVERY_SEAT, index: INFO_LINE, extra: SECOND_NUMBER },
  InfoCountSoldiersInArea: { player: EVERY_SEAT, index: INFO_LINE, extra: SECOND_NUMBER },
  InfoCountAnimalsInArea: { player: EVERY_SEAT, index: INFO_LINE, tribeName: SPECIES, extra: SECOND_NUMBER },
  ChangeAnimalPlayerIdInArea: {
    player: { field: 'from', value: 'wildSeat' },
    tribeName: SPECIES,
    amount: { field: 'limit', value: 'limit' },
    otherPlayer: TO,
  },
  RemoveHPsOfHousesInArea: { amount: HITPOINTS },
  SetHumanX: { humanId: INTO_PEOPLE, amount: SOURCED_COUNT },
  RemoveHPsOfHousesInAreaX: { amount: HITPOINTS, objectId: { field: 'except', value: 'buildingsOrNone' } },
  SetHouseOverlayState: {
    extra: { field: 'overlay', value: 'overlay' },
    flag: { field: 'shown', value: 'flag' },
  },
  SetHouseBuildForbiddenArea: { flag: { field: 'forbidden', value: 'flag' } },
  SetHouseBehaviourFlag: { index: { field: 'trait', value: 'buildingTrait' }, flag: ACTIVE },
  ChangeMissionIdOfVehiclesInRange: { vehicleId: INTO_VEHICLES },
  RemoveVehiclesWithMissionId: { flag: { field: 'withCrew', value: 'flag' } },
  SetImportLandscapeMarker: { flag: PLACED },
  SetVertexColorOnLand: { amount: TINT },
  ChangeMissionIdOfPlayersVehiclesOnContinent: { vehicleId: INTO_VEHICLES },
  ChangeMissionIdOfVehicles: { index: INTO_VEHICLES },
  SetRandomChestOnPosition: { amount: CHEST_FIELD, point: { field: 'point', value: 'pointOrAnywhere' } },
  SetMapAreaMarker: { flag: PLACED, index: STEP },
  SetMapAreaMarkerMagic: { flag: PLACED, index: STEP },
  /** `everywhere` plays the sound with no place, alike wherever the view stands. */
  PlaySound: { point: { field: 'point', value: 'pointOrEverywhere' } },
} as const satisfies Overrides;

type ValuesOf<Specs> = Specs extends FieldSpec
  ? Specs['value']
  : Specs extends readonly (infer Spec)[]
    ? ValuesOf<Spec>
    : Specs extends object
      ? ValuesOf<Specs[keyof Specs]>
      : never;
/** What the fields of the original's rows hold: the values its lines are imported into. */
export type OriginalLineValue = ValuesOf<typeof KIND_FIELDS | typeof PAIR_FIELDS | typeof LINE_OVERRIDES>;

/** The kind the document names each goal and result by, named by the format's own scheme. */
const KIND_NAMES = { ...CONDITION_KINDS, ...ACTION_KINDS } as const;
type FormatKind = (typeof KIND_NAMES)[keyof typeof KIND_NAMES];

/** A field of a line of our own, or one we add to a kind: it names the parameter the game reads it as,
 *  or the two an area's node and range are read as. */
interface OwnField<Param extends string = string> extends FieldSpec {
  /** The kinds of group a field of any of several takes. */
  readonly groups?: LineField['groups'];
  readonly into: Param | readonly [Param, Param];
}
/** A field added to a kind that maps already hold: absent, it reads as `default`, which reproduces
 *  what the kind did before the field. */
interface AddedField<Param extends string = string> extends OwnField<Param> {
  readonly default: unknown;
}

type RunLine = MissionGoal | MissionResult;
/** The parameters the game reads in a line of `Op`, of any of several. */
type ParamOf<Op extends RunLine['opcode']> = Op extends unknown
  ? Exclude<
      keyof Extract<RunLine, { readonly opcode: Op }> & string,
      'opcode' | keyof GoalModifiers | keyof LiveParams
    >
  : never;
/** The fields of each of our own lines among `Name`, each over a parameter the line has. */
type OwnFields<Name extends RunLine['opcode'], Original> = {
  readonly [Op in Exclude<Name, Original>]: readonly OwnField<ParamOf<Op>>[];
};
/** The opcodes stored as `Kind`. */
type OpcodeOf<Kind> = {
  [Op in keyof typeof KIND_NAMES]: (typeof KIND_NAMES)[Op] extends Kind ? Op : never;
}[keyof typeof KIND_NAMES];

const COUNTER = { field: 'counter', value: 'counter', into: 'counter' } as const;
const BUTTON = { field: 'button', value: 'button', into: 'button' } as const;
const QUESTION = { field: 'question', value: 'question', into: 'question' } as const;
const HEALTH_SHARE = { field: 'healthPct', value: 'healthShare', into: 'healthPct' } as const;
const OWN_EVERY_SEAT = { field: 'seat', value: 'everySeat', into: 'player' } as const;
const OWN_SEAT = { field: 'seat', value: 'seat', into: 'player' } as const;
/** The seat whose buildings a condition between two seats looks for. */
const BUILDINGS_OWNER = { field: 'owner', value: 'seat', into: 'otherPlayer' } as const;
/** Whose units a counting info line counts; its reader's own lowers as nothing. */
const COUNTED_SEAT = {
  field: 'countedSeat',
  value: 'countedSeat',
  into: 'counted',
  default: COUNTED_OWN,
} as const;
const OWN_AREA = { field: 'area', value: 'area', into: ['point', 'range'] } as const;
const OWN_AREA_OR_WHOLE_MAP = { field: 'area', value: 'areaOrWholeMap', into: ['point', 'range'] } as const;
/** Percent picks the share of each target's full hit points; points lowers as nothing. */
const HITPOINT_UNIT = { field: 'unit', value: 'hitpointUnit', into: 'percent' } as const;
const HITPOINT_AMOUNT = { field: 'amount', value: 'atLeastOne', into: 'amount' } as const;
const HITPOINT_VALUE = { field: 'value', value: 'count', into: 'amount' } as const;
/** Whether a heal may raise a person past his full hit points, up to the most a temple's blessing does. */
const BEYOND_FULL = { field: 'beyondFull', value: 'flag', into: 'beyondFull' } as const;
const OWN_PEOPLE = { field: 'people', value: 'people', into: 'humanId' } as const;
/** The fields of a march along a route after its group: the route, the end it starts from and what the
 *  group does at the other. A line that names a point in the route's place runs an opcode that reads
 *  neither of the last two. */
const ALONG_ROUTE = [
  { field: 'destination', value: 'pointOrRoute', into: 'points' },
  { field: 'fromEnd', value: 'flag', into: 'reverse', default: false },
  { field: 'atEnd', value: 'routeEnd', into: 'atEnd', default: ROUTE_ENDS[0] },
] as const;
/** The fields of a line that sends a group which only a march along a route reads. */
const ROUTE_ONLY = ['fromEnd', 'atEnd'] as const;
/** Whether a sent group only walks or drives, so nobody attacks what he meets on the way. */
const PEACEFUL = { field: 'peaceful', value: 'flag', into: 'peaceful', default: false } as const;
/** The kind of place a march along a route reads its field of a point or a route as. */
const ALONG_ROUTE_ONLY = { destination: 'route' } as const;
/** The bubble a highlight shows beside its control or over its people, or none. */
const HIGHLIGHT_TEXT = { field: 'text', value: 'textOrNone', into: 'stringId' } as const;
/** The fields of the goals and results of our own, which no row of the original's tables gives. */
const OWN_GOAL_FIELDS = {
  False: [],
  CounterIs: [
    COUNTER,
    { field: 'comparison', value: 'counterComparison', into: 'comparison' },
    { field: 'value', value: 'counterValue', into: 'value' },
  ],
  Chance: [{ field: 'chancePct', value: 'chance', into: 'chancePct' }],
  HumansHealthAtMost: [{ field: 'group', value: 'people', into: 'humanId' }, HEALTH_SHARE],
  VehiclesHealthAtMost: [{ field: 'group', value: 'vehicles', into: 'vehicleId' }, HEALTH_SHARE],
  HousesHealthAtMost: [{ field: 'group', value: 'buildings', into: 'objectId' }, HEALTH_SHARE],
  HumansCarryEquipment: [
    { field: 'group', value: 'people', into: 'humanId' },
    { field: 'good', value: 'good', into: 'good' },
    { field: 'members', value: 'memberQuantifier', into: 'every', default: MEMBER_QUANTIFIERS[0] },
  ],
  DefenceDied: [OWN_SEAT],
  PlayerHouseSeen: [OWN_SEAT, BUILDINGS_OWNER],
  FindHousesByPlayersMM: [OWN_SEAT, BUILDINGS_OWNER, { field: 'range', value: 'range', into: 'range' }],
  ButtonPressed: [BUTTON, { field: 'seat', value: 'seat', into: 'player' }],
  QuestionAnswered: [
    QUESTION,
    { field: 'answer', value: 'questionAnswer', into: 'answer' },
    { field: 'seat', value: 'seat', into: 'player' },
  ],
} as const satisfies OwnFields<MissionGoalName, NameOf<typeof MISSION_GOALS>>;
const OWN_RESULT_FIELDS = {
  EquipHumans: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'good', value: 'good', into: 'good' },
    { field: 'sharePct', value: 'share', into: 'sharePct', default: SHARE_WHOLE_PCT },
  ],
  SetHumansHitpoints: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'hitpoints', value: 'personHitpoints', into: 'hitpoints' },
  ],
  SetHumansScale: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'scalePct', value: 'personScale', into: 'scalePct' },
  ],
  SetHumansFrostBlows: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'active', value: 'flag', into: 'active' },
  ],
  SetHumansFightExperience: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'fightPoints', value: 'fightPoints', into: 'fightPoints' },
  ],
  SetCounter: [COUNTER, { field: 'value', value: 'counterValue', into: 'value' }],
  AddToCounter: [COUNTER, { field: 'amount', value: 'counterValue', into: 'amount' }],
  MovePlace: [
    { field: 'place', value: 'movedPlace', into: 'place' },
    { field: 'group', value: 'namedGroup', into: 'group', groups: GROUP_KINDS },
  ],
  ShowInfoCounter: [
    OWN_EVERY_SEAT,
    { field: 'infoLine', value: 'infoLine', into: 'index' },
    { field: 'text', value: 'text', into: 'stringId' },
    COUNTER,
    { field: 'secondNumber', value: 'integer', into: 'extra' },
  ],
  ActivateRandomMissions: [
    { field: 'rules', value: 'rules', into: 'missionIndexes' },
    { field: 'count', value: 'atLeastOne', into: 'count' },
  ],
  RunMissionResults: [{ field: 'rule', value: 'rule', into: 'missionIndex' }],
  ShowInfoCountdown: [
    OWN_EVERY_SEAT,
    { field: 'infoLine', value: 'infoLine', into: 'index' },
    { field: 'text', value: 'text', into: 'stringId' },
    { field: 'seconds', value: 'seconds', into: 'seconds' },
  ],
  ShowNotice: [
    OWN_EVERY_SEAT,
    { field: 'title', value: 'text', into: 'titleStringId' },
    { field: 'description', value: 'textOrNone', into: 'detailStringId' },
  ],
  DamageHumansInArea: [OWN_EVERY_SEAT, OWN_AREA, HITPOINT_AMOUNT, HITPOINT_UNIT],
  HealHumansInAreaBy: [OWN_EVERY_SEAT, OWN_AREA, HITPOINT_AMOUNT, HITPOINT_UNIT, BEYOND_FULL],
  DamageHumans: [OWN_PEOPLE, HITPOINT_AMOUNT, HITPOINT_UNIT],
  KillHumans: [OWN_PEOPLE, OWN_AREA_OR_WHOLE_MAP],
  DressHumans: [OWN_PEOPLE, { field: 'palettes', value: 'palettes', into: 'palettes' }],
  HealHumans: [OWN_PEOPLE, HITPOINT_AMOUNT, HITPOINT_UNIT, BEYOND_FULL],
  /** For good at 0 seconds. */
  SetHumansBehaviourInArea: [
    OWN_EVERY_SEAT,
    OWN_AREA,
    { field: 'behavior', value: 'personTraits', into: 'amount' },
    { field: 'active', value: 'flag', into: 'flag' },
    { field: 'seconds', value: 'seconds', into: 'seconds', default: 0 },
  ],
  ApplyEffectInArea: [
    OWN_EVERY_SEAT,
    OWN_AREA,
    { field: 'effect', value: 'effect', into: 'effect' },
    { field: 'amountPct', value: 'effectShare', into: 'amountPct' },
  ],
  ApplyEffectToHumans: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'effect', value: 'effect', into: 'effect' },
    { field: 'amountPct', value: 'effectShare', into: 'amountPct' },
  ],
  RepairHouses: [
    { field: 'buildings', value: 'buildings', into: 'objectId' },
    HITPOINT_AMOUNT,
    HITPOINT_UNIT,
  ],
  SetHousesHitpoints: [
    { field: 'buildings', value: 'buildings', into: 'objectId' },
    HITPOINT_VALUE,
    HITPOINT_UNIT,
  ],
  SetVehiclesHitpoints: [
    { field: 'vehicles', value: 'vehicles', into: 'vehicleId' },
    HITPOINT_VALUE,
    HITPOINT_UNIT,
  ],
  AddFishInArea: [OWN_AREA, { field: 'amount', value: 'fishCount', into: 'amount' }],
  RemoveFishInArea: [OWN_AREA],
  RemoveLandscapeTypeInArea: [
    { field: 'object', value: 'landscape', into: 'landscape' },
    OWN_AREA_OR_WHOLE_MAP,
  ],
  HighlightControl: [
    OWN_EVERY_SEAT,
    { field: 'control', value: 'uiControl', into: 'control' },
    HIGHLIGHT_TEXT,
  ],
  HighlightBuilding: [
    OWN_EVERY_SEAT,
    { field: 'houseType', value: 'houseType', into: 'houseType' },
    HIGHLIGHT_TEXT,
  ],
  ClearHighlights: [OWN_EVERY_SEAT],
  HighlightHumans: [OWN_EVERY_SEAT, { field: 'people', value: 'people', into: 'humanId' }, HIGHLIGHT_TEXT],
  PlayMusic: [
    OWN_EVERY_SEAT,
    { field: 'music', value: 'music', into: 'music' },
    { field: 'play', value: 'musicPlay', into: 'once', default: 'loop' },
  ],
  ReplaceHumansWeapon: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'weapon', value: 'good', into: 'weapon' },
    { field: 'newWeapon', value: 'good', into: 'newWeapon' },
  ],
  SetPlayerLootless: [
    { field: 'seat', value: 'seat', into: 'player' },
    { field: 'lootless', value: 'flag', into: 'lootless' },
  ],
  SetDarkness: [{ field: 'darknessPct', value: 'darkness', into: 'darknessPct' }],
  PlayVideo: [OWN_EVERY_SEAT, { field: 'film', value: 'mapFilm', into: 'film' }],
  ExploreAreaFor: [
    { field: 'seat', value: 'seat', into: 'player' },
    OWN_AREA,
    { field: 'seconds', value: 'seconds', into: 'seconds' },
  ],
  LimitSight: [OWN_EVERY_SEAT, { field: 'range', value: 'sightRange', into: 'range' }],
  ShowButton: [BUTTON, OWN_EVERY_SEAT],
  HideButton: [BUTTON, OWN_EVERY_SEAT],
  /** The reason the locked button gives in its hover, or none. */
  LockButton: [BUTTON, OWN_EVERY_SEAT, { field: 'text', value: 'textOrNone', into: 'stringId' }],
  UnlockButton: [BUTTON, OWN_EVERY_SEAT],
  AskQuestion: [QUESTION, OWN_EVERY_SEAT],
  CloseQuestion: [QUESTION, OWN_EVERY_SEAT],
  FixCameraPosition: [
    OWN_EVERY_SEAT,
    { field: 'point', value: 'point', into: 'point' },
    { field: 'seconds', value: 'seconds', into: 'seconds' },
  ],
  UnfixCameraPosition: [OWN_EVERY_SEAT],
  /** The area's centre is where the animals go, its range how far they roam from it. */
  SendAnimals: [{ field: 'animals', value: 'animals', into: 'objectId' }, OWN_AREA],
  SetAnimalsHoldPlace: [
    { field: 'animals', value: 'animals', into: 'objectId' },
    { field: 'active', value: 'flag', into: 'active' },
  ],
  SetMapAreaMarkerFire: [OWN_AREA, { ...PLACED, into: 'flag' }, { ...STEP, into: 'index' }],
  SendHumanAlongRoute: [{ ...GROUP.people, into: 'humanId' }, ...ALONG_ROUTE],
  SendVehicleAlongRoute: [{ ...GROUP.vehicles, into: 'vehicleId' }, ...ALONG_ROUTE],
} as const satisfies OwnFields<MissionResultName, NameOf<typeof MISSION_RESULTS>>;

/** A kind that runs the opcode another kind stores, over fields of its own, each under one of the
 *  opcode's parameters. The import stores a line of the opcode as the opcode's kind, then as this one
 *  where the content says the line is one of its. */
interface SharedKind {
  readonly runs: string;
  readonly fields: readonly OwnField[];
}

/** The action kinds that run another kind's result: a chest `SetLandscape` lays, whose size is the
 *  chest's contents type. */
const SHARED_RESULT_KINDS = {
  placeChest: {
    runs: 'SetLandscape',
    fields: [
      { field: 'point', value: 'point', into: 'point' },
      { field: 'object', value: 'landscape', into: 'landscape' },
      { field: 'contents', value: 'chestType', into: 'level' },
      { field: 'force', value: 'flag', into: 'flag' },
    ],
  },
} as const satisfies Readonly<Record<string, SharedKind & { readonly runs: MissionResultName }>>;

/**
 * The fields added to kinds after their first release, by kind, after the kind's own. Each is
 * optional with a default: a document written before the field is one written with the default.
 */
const ADDED_FIELDS = {
  /** Every seat: the sound as the original plays it, for everyone near its point. */
  playSound: [{ ...OWN_EVERY_SEAT, default: 'every' }],
  /** Every seat: the page as the original opens it. */
  showPage: [{ ...OWN_EVERY_SEAT, default: 'every' }],
  /** From the start: the tally as the original keeps it. */
  casualtyCount: [{ field: 'since', value: 'casualtySince', into: 'sinceActivation', default: 'start' }],
  /** In points: the hit points as the original takes them. */
  damageBuildingsInArea: [{ ...HITPOINT_UNIT, default: 'points' }],
  /** Adding: what the line did before it had an operation. */
  addToCounter: [{ field: 'operation', value: 'counterOperation', into: 'operation', default: 'add' }],
  /** At most: what the condition asked before it had a comparison. */
  groupHealthAtMost: [
    { field: 'comparison', value: 'healthComparison', into: 'comparison', default: 'atMost' },
  ],
  /** From half its seconds: the draw as the original makes it. */
  randomTimePassed: [
    { field: 'minSeconds', value: 'minSeconds', into: 'minSeconds', default: HALF_TIME_MIN_SECONDS },
  ],
  /** The reader's own: the count as the original keeps it. */
  showInfoGoodsAmountInArea: [COUNTED_SEAT],
  showInfoBuildingCountInArea: [COUNTED_SEAT],
  showInfoPersonCountInArea: [COUNTED_SEAT],
  showInfoSoldierCountInArea: [COUNTED_SEAT],
  showInfoAnimalCountInArea: [COUNTED_SEAT],
  /** Not peaceful: the group's fighters attack what they meet on the way. */
  sendGroup: [PEACEFUL],
} as const satisfies { readonly [Kind in FormatKind]?: readonly AddedField<ParamOf<OpcodeOf<Kind>>>[] };

/** An opcode a kind may run as, tried in its order: what the stored fields it does not read must
 *  hold for it, and the rings its range runs past the circle the line stores. */
interface PickRule<Opcode extends string = string> {
  readonly opcode: Opcode;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly ringsShort?: number;
  /** Stored fields with a default the opcode neither reads nor is picked by: a line it runs leaves
   *  each out. */
  readonly ignores?: readonly string[];
  /** The one kind of place the opcode runs for in a field it reads as several, by field. */
  readonly places?: Readonly<Record<string, PlaceValue>>;
}

/**
 * How a kind of several opcodes, or with a field no opcode reads, picks the opcode a line runs as
 * ({@link linePick}). A kind without one has one opcode, which reads every field the kind stores.
 */
export interface PickSpec<Opcode extends string = string> {
  /** The opcode whose fields the kind stores, in its parameter order; a line's type is read off it. */
  readonly stores: Opcode;
  /** Fields the kind stores after the stored opcode's, which no opcode reads: they pick one. */
  readonly fields?: readonly FieldSpec[];
  /** The opcodes in the order they are tried; absent, the kind's opcodes but its aliases in table
   *  order, told apart by the kinds of group they read. */
  readonly picks?: readonly PickRule<Opcode>[];
  /** An opcode tried once more after the picks, with the names of two of its fields exchanged: it
   *  reads the line's two groups the other way round. */
  readonly swaps?: readonly { readonly opcode: Opcode; readonly fields: readonly [string, string] }[];
  /** Opcodes a line is imported from and never lowered to: the game runs them as a pick does. */
  readonly aliases?: readonly Opcode[];
}

/** The kinds that pick among opcodes or store a field no opcode reads, by kind. A line lowers to the
 *  first pick its values match, whichever of two opcodes the game runs alike its source spelled. */
const LINE_PICKS = {
  /** The wild animals are those of script player 20. */
  animalCount: {
    stores: 'NumberOfAnimals',
    picks: [{ opcode: 'CheckNumberOfWildAnimals', values: { seat: 'wild' } }, { opcode: 'NumberOfAnimals' }],
  },
  casualtyCount: {
    stores: 'NumberOfHumansDied',
    fields: [{ field: 'tally', value: 'casualtyTally' }],
    picks: [
      { opcode: 'NumberOfHumansDied', values: { tally: 'peopleLost' } },
      { opcode: 'SoldiersDied', values: { tally: 'soldiersLost' } },
      { opcode: 'NumberOfHumansKilled', values: { tally: 'peopleKilled' } },
    ],
  },
  /** One person is the result that spawns one. */
  spawnPeople: {
    stores: 'SetHumanX',
    picks: [{ opcode: 'SetHuman', values: { count: 1 } }, { opcode: 'SetHumanX' }],
  },
  /** The import marker alone is the result of its own. */
  setPeopleBehavior: {
    stores: 'SetHumanBehaviourFlag',
    picks: [
      { opcode: 'SetImportHumanFlag', values: { behavior: ['imported'] } },
      { opcode: 'SetHumanBehaviourFlag' },
    ],
  },
  tintArea: {
    stores: 'SetVertexColor',
    fields: [{ field: 'landOnly', value: 'flag' }],
    picks: [
      { opcode: 'SetVertexColorOnLand', values: { landOnly: true } },
      { opcode: 'SetVertexColor', values: { landOnly: false } },
    ],
  },
  setAreaMarkers: {
    stores: 'SetMapAreaMarker',
    fields: [{ field: 'style', value: 'markerStyle' }],
    picks: [
      { opcode: 'SetMapAreaMarkerMagic', values: { style: 'magicCircle' } },
      { opcode: 'SetMapAreaMarkerFire', values: { style: 'fireCircle' } },
      { opcode: 'SetMapAreaMarker', values: { style: 'plain' } },
    ],
  },
  /** `none` runs the result that spares no building, a group or `untaggedBuildings` the one that spares
   *  the buildings it names. */
  damageBuildingsInArea: {
    stores: 'RemoveHPsOfHousesInAreaX',
    picks: [
      { opcode: 'RemoveHPsOfHousesInArea', values: { except: 'none' } },
      { opcode: 'RemoveHPsOfHousesInAreaX' },
    ],
  },
  dropChest: {
    stores: 'SetRandomChestOnPosition',
    picks: [
      { opcode: 'SetRandomChestOnRandomPos', values: { point: 'anywhere' } },
      { opcode: 'SetRandomChestOnPosition' },
    ],
  },
  /** The result that takes every object stops one ring short of its range, which the stored area
   *  leaves out, so every removal clears the circle its area draws. */
  removeObjectsInArea: {
    stores: 'RemoveLandscapesInArea',
    fields: [{ field: 'objects', value: 'removalObjects' }],
    picks: [
      { opcode: 'RemoveLandscapesInArea', values: { objects: 'all' }, ringsShort: 1 },
      { opcode: 'RemoveBlockerLandscapeInArea', values: { objects: 'blockers' } },
      { opcode: 'RemoveFXWaveLandscapeInArea', values: { objects: 'waves' } },
      { opcode: 'RemoveFXSmokeLandscapeInArea', values: { objects: 'smoke' } },
      { opcode: 'RemoveFX1LandscapeInArea', values: { objects: 'fogAndWaterfalls' } },
      { opcode: 'RemoveFX2LandscapeInArea', values: { objects: 'fireAndSmoke' } },
    ],
  },
  /** A kind of several kinds of group runs the opcode that reads the kinds its groups are. */
  groupGone: { stores: 'HumansDied' },
  groupHealthAtMost: { stores: 'HumansHealthAtMost' },
  groupRevealed: { stores: 'FindHumans' },
  groupInArea: { stores: 'FindPosByHumans' },
  /** A people group near a vehicles group is a vehicles group near a people group. */
  groupNear: {
    stores: 'FindHumansByHumans',
    swaps: [{ opcode: 'FindHumansByVehicles', fields: ['group', 'otherGroup'] }],
  },
  goodsAmountInGroup: { stores: 'GoodsInHouses' },
  removeGroup: { stores: 'RemoveHumans' },
  transferGroup: { stores: 'ChangeHumanPlayerId' },
  /** To a point the group goes as the original sends it; along a route it marches as "Rule semantics"
   *  43 says, and a point reads neither end of a march. A vehicle sent to a point attacks nothing on
   *  the way, so it reads no `peaceful`. */
  sendGroup: {
    stores: 'SendHumanAlongRoute',
    picks: [
      { opcode: 'SendHuman', ignores: ROUTE_ONLY },
      { opcode: 'SendVehicle', ignores: [...ROUTE_ONLY, PEACEFUL.field] },
      { opcode: 'SendHumanAlongRoute', places: ALONG_ROUTE_ONLY },
      { opcode: 'SendVehicleAlongRoute', places: ALONG_ROUTE_ONLY },
    ],
  },
  addGoodsToGroup: { stores: 'AddGoodsToHouses' },
  /** The game runs both results alike; the alias reads its parameters in another order. */
  groupPeopleInArea: { stores: 'ChangeHumanObjectIdInArea', aliases: ['ChangeMissionIdOfHumanInRange'] },
} as const satisfies { readonly [Kind in FormatKind]?: PickSpec<MissionGoalName | MissionResultName> };

/** One stored field of a typed line. */
export interface LineField {
  readonly name: string;
  readonly value: LineValue;
  /** The parameters of the line the game runs that it stands for: one, or two merged; none for a
   *  field that only picks the opcode. Several fields may stand for one parameter together. */
  readonly into: readonly string[];
  /** What the field reads as when the line leaves it out; a field with neither this nor `optional` is
   *  always stored. */
  readonly default?: unknown;
  /** The kinds of group a field of several kinds takes, in the order its picks read them. */
  readonly groups?: readonly GroupKind[];
  /** The line may leave the field out, which then holds nothing; such a field is never null. */
  readonly optional?: true;
  /** A field of ours on a kind of the original's, which an original line never holds: one imported from
   *  it reads as the default. */
  readonly added?: true;
}

/** An opcode a kind runs as, or is imported from. */
export interface LinePick<Opcode extends string = string> {
  readonly opcode: Opcode;
  /** The kind's fields the opcode reads, under its parameters; a field of several kinds of group holds
   *  the one kind the opcode reads. */
  readonly fields: readonly LineField[];
  /** What the kind's other fields hold for the opcode to run, and hold once a line of it is imported. */
  readonly values: Readonly<Record<string, unknown>>;
  /** The kind of group each field of several kinds names for the opcode to run. */
  readonly groupKinds: Readonly<Record<string, GroupKind>>;
  /** The kind of place each field of several kinds names for the opcode to run. */
  readonly placeKinds: Readonly<Record<string, PlaceValue>>;
  /** The stored fields the opcode does not read, which a line it runs leaves out. */
  readonly ignores?: readonly string[];
  /** The rings the opcode falls short of its range by: its one area field stores the circle it acts
   *  on, and the range it runs with is that many hexes larger. */
  readonly ringsShort?: number;
  /** The parameters the game does not read, which no field stores, with what a line lowers each as. */
  readonly unreadParams?: Readonly<Record<string, unknown>>;
}

/** The stored fields of each kind of one list, the opcodes each kind runs as, the kind every opcode is
 *  stored as, and the pick a line of each opcode is imported as. */
export interface LineTable<Name extends string, Opcode extends string> {
  readonly fields: Readonly<Record<Name, readonly LineField[]>>;
  /** In the order {@link linePick} tries them. */
  readonly picks: Readonly<Record<Name, readonly LinePick<Opcode>[]>>;
  readonly kinds: Readonly<Record<Opcode, Name>>;
  readonly imports: Readonly<Record<Opcode, LinePick<Opcode>>>;
}

/** What {@link lineTable} builds a table from besides the original's rows. */
export interface LineTableParts {
  /** By opcode name, then by parameter kind or `first+second` pair; a list stores the parameter as
   *  several fields. */
  readonly overrides: {
    readonly [op: string]:
      | { readonly [slot: string]: FieldSpec | UnreadSpec | readonly FieldSpec[] | undefined }
      | undefined;
  };
  /** The kind each opcode is stored as; an opcode without one keeps its name. */
  readonly names: { readonly [op: string]: string | undefined };
  readonly own: { readonly [name: string]: readonly OwnField[] };
  readonly added: { readonly [name: string]: readonly AddedField[] | undefined };
  readonly picks: { readonly [name: string]: PickSpec | undefined };
  /** The kinds that run another kind's opcode ({@link SharedKind}), by kind. */
  readonly shared?: { readonly [name: string]: SharedKind | undefined };
}

/** A spec as the stored field standing for the parameters `into`. */
function specField({ field, value, ...rest }: FieldSpec, into: readonly string[]): LineField {
  return {
    name: field,
    value,
    into,
    ...('default' in rest ? { default: rest.default } : {}),
    ...(rest.optional === true ? { optional: true } : {}),
  };
}

const ownField = ({ into, groups, ...spec }: OwnField): LineField => ({
  ...specField(spec, typeof into === 'string' ? [into] : [...into]),
  ...(groups === undefined ? {} : { groups }),
});

/** The fields an opcode's row stores, and the parameters it does not read with what each lowers as. */
interface RowFields {
  readonly fields: readonly LineField[];
  readonly unread: Readonly<Record<string, unknown>>;
}

/**
 * The fields of the opcode `op` of parameters `params` in their order: a pair the opcode's overrides
 * `own` name, or {@link PAIR_FIELDS} for an opcode that does not override the pair's first parameter,
 * becomes one field, every other parameter takes its override, one field or several, or its kind's
 * field; an override the game does not read stores none. Throws when a paired parameter stands alone
 * or a second seat or a house's name has no role.
 */
function rowFields(
  op: string,
  params: readonly string[],
  own: { readonly [slot: string]: FieldSpec | UnreadSpec | readonly FieldSpec[] | undefined },
): RowFields {
  const pairs: Readonly<Record<string, FieldSpec | undefined>> = PAIR_FIELDS;
  const kinds: Readonly<Record<string, FieldSpec | undefined>> = KIND_FIELDS;
  const names: Readonly<Record<string, { readonly field: string } | undefined>> = MISSION_PARAMS;
  const fields: LineField[] = [];
  const unread: Record<string, unknown> = {};
  for (let at = 0; at < params.length; ) {
    const kind = params[at];
    const next = params[at + 1];
    if (kind === undefined) break;
    const pair = next === undefined ? undefined : `${kind}+${next}`;
    const shared = own[kind] === undefined && pair !== undefined ? pairs[pair] : undefined;
    const paired = pair === undefined ? undefined : (own[pair] ?? shared);
    const spec = paired ?? own[kind] ?? kinds[kind];
    if (spec === undefined) throw new Error(`${op}: ${kind} stands without its pair or its role`);
    const taken = paired === undefined || next === undefined ? [kind] : [kind, next];
    const into = taken.map((each) => names[each]?.field ?? each);
    if ('lowered' in spec) for (const param of into) unread[param] = spec.lowered;
    else fields.push(...('field' in spec ? [spec] : spec).map((each) => specField(each, into)));
    at += taken.length;
  }
  return { fields, unread };
}

/** The named group a line that gives a group writes for none. */
const NO_GROUP = 'none';

/** The kind of group a field of `value` names, for a value of one kind. */
function groupKindOf(value: LineValue): GroupKind | undefined {
  return GROUP_KINDS.find((kind) => LINE_TARGETS[value] === kind);
}

const holds = (value: LineValue, held: unknown): boolean => LINE_VALUES[value].safeParse(held).success;

/**
 * `field` of the stored opcode as its kind stores it: a field the picks `read` as groups of several
 * kinds becomes a `group` of each. Throws for one read as no group, or written as several kinds.
 */
function storedField(kind: string, field: LineField, read: readonly (readonly LineField[])[]): LineField {
  const values = read.flatMap((list) =>
    list.filter((each) => each.name === field.name).map((each) => each.value),
  );
  const kinds = [...new Set(values.map(groupKindOf))];
  if (kinds.length <= 1) return field;
  const groups = kinds.filter((each) => each !== undefined);
  if (groups.length < kinds.length || values.some((value) => holds(value, NO_GROUP)))
    throw new Error(`${kind}: ${field.name} is read as no one kind of group`);
  return { ...field, value: 'group', groups };
}

/** Whether the kind of the group `field` holds picks the opcode a line runs; a `namedGroup` is read of any
 *  kind by one. */
export const picksByKind = (field: LineField): boolean => field.value === 'group';

/** The kinds of place a field of several holds, by its value, each the value of a field of that one
 *  kind: an opcode that reads the field as one of them runs the lines that name such a place. */
const PLACE_UNIONS = { pointOrRoute: ['point', 'route'] } as const satisfies Partial<
  Record<LineValue, readonly LineValue[]>
>;
type PlaceValue = (typeof PLACE_UNIONS)[keyof typeof PLACE_UNIONS][number];

/** The kinds of place a field of `value` holds where it holds several, else undefined. */
function placeUnion(value: LineValue): readonly PlaceValue[] | undefined {
  const unions: Readonly<Partial<Record<LineValue, readonly PlaceValue[]>>> = PLACE_UNIONS;
  return unions[value];
}

/** The kind of place `held` names among `kinds`, by the form of its id; undefined for no such place. */
function placeKindOf(kinds: readonly PlaceValue[], held: unknown): PlaceValue | undefined {
  return kinds.find((kind) => holds(kind, held));
}

/** One pick of a kind before it is checked against what the kind stores. */
interface DraftPick extends PickRule {
  /** The fields of the opcode, a swap's under each other's names. */
  readonly read: readonly LineField[];
}

/**
 * The pick `draft` of kind `kind`, whose stored fields are `stored` and whose added fields every pick
 * that does not ignore them reads too. Throws for a field the kind does not store or stores as another
 * value, a field it neither reads nor gives a value it holds, a field of several kinds of group it does
 * not read, and a ring short of no single area.
 */
function pickOf(
  kind: string,
  { opcode, read, values = {}, ringsShort, ignores = [], places = {} }: DraftPick,
  stored: readonly LineField[],
  added: readonly LineField[],
): LinePick {
  const fields = [...read, ...added.filter((field) => !ignores.includes(field.name))];
  const groupKinds: Record<string, GroupKind> = {};
  const placeKinds: Record<string, PlaceValue> = {};
  for (const field of read) {
    const own = stored.find((each) => each.name === field.name);
    if (own === undefined)
      throw new Error(`${kind}: ${opcode} reads ${field.name}, which the kind does not store`);
    const reads = groupKindOf(field.value);
    if (!picksByKind(own)) {
      const place = placeUnion(own.value)?.find((each) => each === field.value);
      if (place !== undefined) placeKinds[field.name] = place;
      else if (own.value !== field.value)
        throw new Error(`${kind}: ${opcode} reads ${field.name} as ${field.value}, stored as ${own.value}`);
    } else if (reads === undefined || own.groups?.includes(reads) !== true) {
      throw new Error(`${kind}: ${opcode} reads ${field.name} as no kind of group it stores`);
    } else groupKinds[field.name] = reads;
  }
  for (const [name, place] of Object.entries(places)) {
    const own = stored.find((each) => each.name === name);
    if (own === undefined || name in placeKinds || placeUnion(own.value)?.includes(place) !== true)
      throw new Error(`${kind}: ${opcode} runs for ${name} of a kind of place the field does not hold`);
    placeKinds[name] = place;
  }
  for (const name of ignores) {
    const own = stored.find((each) => each.name === name);
    if (own === undefined || !('default' in own) || fields.some((field) => field.name === name))
      throw new Error(`${kind}: ${opcode} ignores ${name}, no unread field with a default`);
  }
  const unread = stored.filter(
    (own) => !ignores.includes(own.name) && !fields.some((field) => field.name === own.name),
  );
  const given = Object.keys(values);
  if (given.length !== unread.length || unread.some((own) => !given.includes(own.name)))
    throw new Error(
      `${kind}: ${opcode} gives a value to ${unread.map((own) => own.name).join(', ') || 'no field'}`,
    );
  for (const own of unread) {
    if (picksByKind(own)) throw new Error(`${kind}: ${opcode} reads no ${own.name}, which picks by kind`);
    if (!holds(own.value, values[own.name]))
      throw new Error(`${kind}: ${opcode} gives ${own.name} no value it holds`);
  }
  if (ringsShort !== undefined) {
    const areas = read.filter((field) => field.value === 'area').length;
    if (!Number.isInteger(ringsShort) || ringsShort < 1 || areas !== 1)
      throw new Error(`${kind}: ${opcode} falls short of the range of no one area`);
  }
  return {
    opcode,
    fields,
    values,
    groupKinds,
    placeKinds,
    ...(ignores.length === 0 ? {} : { ignores }),
    ...(ringsShort === undefined ? {} : { ringsShort }),
  };
}

/** A value no pick names, standing for every value of a field outside the ones picks name. */
const OTHER = Symbol('another value');

/** The values a field that picks may hold, as far as picks tell them apart: every value of a flag or a
 *  closed list, else those `given` and {@link OTHER}. */
function pickedDomain(field: LineField, given: readonly unknown[]): readonly unknown[] {
  const schema = LINE_VALUES[field.value];
  if (schema instanceof z.ZodBoolean) return [true, false];
  if (schema instanceof z.ZodEnum) return schema.options;
  return [...given.filter((value, at) => given.findIndex((each) => sameValue(each, value)) === at), OTHER];
}

/** Whether `pick` runs a line holding `line` in the fields that tell picks apart. */
function picksLine(pick: LinePick, line: Readonly<Record<string, unknown>>): boolean {
  return (
    Object.entries(pick.values).every(([name, value]) => sameValue(line[name], value)) &&
    Object.entries(pick.groupKinds).every(([name, kind]) => line[name] === kind) &&
    Object.entries(pick.placeKinds).every(([name, kind]) => line[name] === kind)
  );
}

/**
 * Throws unless the picks of `kind` run every line: for each value the fields that pick may hold and
 * each kind of group its fields of several kinds may name, some pick takes the line, so a field
 * checked on its own is checked whole; and unless every pick is the first to take some line.
 */
function checkPicks(kind: string, stored: readonly LineField[], picks: readonly LinePick[]): void {
  const told = stored.filter((field) => picks.some((pick) => field.name in pick.values));
  const axes: [string, readonly unknown[]][] = [
    ...told.map((field): [string, readonly unknown[]] => [
      field.name,
      pickedDomain(
        field,
        picks.flatMap((pick) => (field.name in pick.values ? [pick.values[field.name]] : [])),
      ),
    ]),
    ...stored.flatMap((field): [string, readonly unknown[]][] =>
      picksByKind(field) && field.groups !== undefined ? [[field.name, field.groups]] : [],
    ),
    ...stored.flatMap((field): [string, readonly unknown[]][] => {
      const places = placeUnion(field.value);
      const told = picks.some((pick) => field.name in pick.placeKinds);
      return places !== undefined && told ? [[field.name, places]] : [];
    }),
  ];
  let lines: Readonly<Record<string, unknown>>[] = [{}];
  for (const [name, domain] of axes)
    lines = lines.flatMap((line) => domain.map((value) => ({ ...line, [name]: value })));
  const said = (line: Readonly<Record<string, unknown>>): string =>
    Object.entries(line)
      .map(([name, value]) => `${name} ${value === OTHER ? 'another value' : JSON.stringify(value)}`)
      .join(', ');
  const taking = new Set<LinePick>();
  for (const line of lines) {
    const pick = picks.find((each) => picksLine(each, line));
    if (pick === undefined) throw new Error(`${kind}: no opcode runs a line of ${said(line)}`);
    taking.add(pick);
  }
  for (const pick of picks) if (!taking.has(pick)) throw new Error(`${kind}: ${pick.opcode} is never picked`);
}

/**
 * The stored fields, picks and imports of kind `kind` of opcodes `ops` in table order, of fields
 * `fieldsOf`, picked as `spec` says. Throws for a kind of several opcodes without a spec, an opcode
 * of the spec that is not the kind's or no pick or alias of it, and wherever {@link pickOf} or
 * {@link checkPicks} throws.
 */
function kindTable(
  kind: string,
  ops: readonly string[],
  fieldsOf: (op: string) => readonly LineField[],
  given: PickSpec | undefined,
  added: readonly LineField[],
) {
  const [only] = ops;
  if (given === undefined && (only === undefined || ops.length > 1))
    throw new Error(`${kind}: ${ops.join(', ')} are one kind, which names the opcode it stores`);
  const spec: PickSpec = given ?? { stores: only ?? kind };
  const own = (op: string): readonly LineField[] => {
    if (!ops.includes(op)) throw new Error(`${kind}: ${op} is no opcode of the kind`);
    return fieldsOf(op);
  };
  const aliases = spec.aliases ?? [];
  const rules = spec.picks ?? ops.filter((op) => !aliases.includes(op)).map((opcode) => ({ opcode }));
  const drafts: DraftPick[] = [
    ...rules.map((rule) => ({ ...rule, read: own(rule.opcode) })),
    ...(spec.swaps ?? []).map(({ opcode, fields: [a, b] }) => {
      const read = own(opcode);
      if (!read.some((field) => field.name === a) || !read.some((field) => field.name === b))
        throw new Error(`${kind}: ${opcode} has no ${a} and ${b} to swap`);
      return {
        opcode,
        read: read.map((field) => ({
          ...field,
          name: field.name === a ? b : field.name === b ? a : field.name,
        })),
      };
    }),
  ];
  const stored = [
    ...own(spec.stores).map((field) =>
      storedField(
        kind,
        field,
        drafts.map((draft) => draft.read),
      ),
    ),
    ...(spec.fields ?? []).map(({ field, value }): LineField => ({ name: field, value, into: [] })),
    ...added,
  ];
  for (const [at, field] of stored.entries()) {
    if (stored.findIndex((other) => other.name === field.name) !== at)
      throw new Error(`${kind}: two parameters store as ${field.name}`);
  }
  const picks = drafts.map((draft) => pickOf(kind, draft, stored, added));
  checkPicks(kind, stored, picks);
  const swapped = picks.slice(rules.length);
  const imports = new Map<string, LinePick>();
  for (const op of ops) {
    const lowered = picks.find((pick) => pick.opcode === op && !swapped.includes(pick));
    if ((lowered === undefined) === !aliases.includes(op))
      throw new Error(`${kind}: ${op} is not exactly one of a pick and an alias`);
    imports.set(op, lowered ?? pickOf(kind, { opcode: op, read: own(op) }, stored, added));
  }
  return { stored, picks, imports };
}

/**
 * The table of every kind: each opcode's fields are those of the original's `rows` in parameter order
 * ({@link rowFields}) or of a kind of our own; opcodes `parts.names` names as one kind are that kind,
 * picked as `parts.picks` says ({@link PickSpec}). A kind stores its stored opcode's fields, a field
 * several kinds of group are read in as a group of each, then the fields that only pick, then the
 * fields added to it. Throws when an opcode is named twice, two fields of one kind share a name, or
 * the picks of a kind do not run each line by exactly one opcode ({@link kindTable}).
 */
export function lineTable<Name extends string, Opcode extends string>(
  rows: readonly OpcodeRow[],
  parts: LineTableParts,
): LineTable<Name, Opcode> {
  const opcodeFields = new Map<string, readonly LineField[]>();
  const unreadOf = new Map<string, Readonly<Record<string, unknown>>>();
  const define = (op: string, list: readonly LineField[]): void => {
    if (opcodeFields.has(op)) throw new Error(`two opcodes are named ${op}`);
    opcodeFields.set(op, list);
  };
  for (const [op, ...params] of rows) {
    const { fields: list, unread } = rowFields(op, params, parts.overrides[op] ?? {});
    define(op, list);
    if (Object.keys(unread).length > 0) unreadOf.set(op, unread);
  }
  for (const [op, list] of Object.entries(parts.own)) define(op, list.map(ownField));
  const withUnread = (pick: LinePick): LinePick => {
    const unread = unreadOf.get(pick.opcode);
    return unread === undefined ? pick : { ...pick, unreadParams: unread };
  };
  const byKind = new Map<string, string[]>();
  for (const op of opcodeFields.keys()) {
    const name = parts.names[op] ?? op;
    byKind.set(name, [...(byKind.get(name) ?? []), op]);
  }
  const fields: Record<string, readonly LineField[]> = {};
  const picks: Record<string, readonly LinePick[]> = {};
  const kinds: Record<string, string> = {};
  const imports: Record<string, LinePick> = {};
  for (const [name, ops] of byKind) {
    const added = (parts.added[name] ?? []).map((spec): LineField => ({ ...ownField(spec), added: true }));
    const built = kindTable(name, ops, (op) => opcodeFields.get(op) ?? [], parts.picks[name], added);
    fields[name] = built.stored;
    picks[name] = built.picks.map(withUnread);
    for (const [op, pick] of built.imports) {
      kinds[op] = name;
      imports[op] = withUnread(pick);
    }
  }
  for (const [name, shared] of Object.entries(parts.shared ?? {})) {
    if (shared === undefined) continue;
    const params = (opcodeFields.get(shared.runs) ?? []).flatMap((field) => field.into);
    const own = shared.fields.map(ownField);
    const written = own.flatMap((field) => field.into);
    if (name in fields) throw new Error(`${name}: a kind of an opcode already has the name`);
    if (params.length !== written.length || !params.every((param) => written.includes(param)))
      throw new Error(`${name}: its fields are not the parameters of ${shared.runs}`);
    fields[name] = own;
    picks[name] = [{ opcode: shared.runs, fields: own, values: {}, groupKinds: {}, placeKinds: {} }];
  }
  // Every opcode of the rows and of our own wrote the entries of its name.
  return { fields, picks, kinds, imports } as unknown as LineTable<Name, Opcode>;
}

/**
 * The pick a line runs as: the first of `picks` whose values it holds and whose groups `kindOf` finds
 * of the kinds it reads, an untagged form reading as its kind. Undefined for a line none runs: an unfilled field
 * that picks, or a group of a kind no pick reads or that names nothing.
 */
export function linePick<Pick extends LinePick>(
  picks: readonly Pick[],
  line: Readonly<Record<string, unknown>>,
  kindOf: (id: string) => GroupKind | undefined,
): Pick | undefined {
  const kinds = (name: string): GroupKind | undefined => {
    const value = line[name];
    const untagged = untaggedKind(value);
    if (untagged !== undefined) return untagged;
    return typeof value === 'string' ? kindOf(value) : undefined;
  };
  return picks.find(
    (pick) =>
      Object.entries(pick.values).every(([name, value]) => sameValue(line[name] ?? null, value)) &&
      Object.keys(pick.groupKinds).every((name) => kinds(name) === pick.groupKinds[name]) &&
      readsPlaces(pick, line),
  );
}

/** Whether `line` names, in each field of several kinds of place, the kind `pick` reads it as. */
function readsPlaces(pick: LinePick, line: Readonly<Record<string, unknown>>): boolean {
  return Object.entries(pick.placeKinds).every(
    ([name, kind]) => placeKindOf(Object.values(PLACE_UNIONS).flat(), line[name]) === kind,
  );
}

type OpcodeRows = readonly OpcodeRow[];
/** What the types of a table are read from: the parts {@link lineTable} builds it from. */
interface LineTypeParts {
  readonly overrides: object;
  readonly names: object;
  readonly added: object;
  readonly picks: object;
}

type KindName<N, Parts extends LineTypeParts> = N extends keyof Parts['names'] ? Parts['names'][N] : N;
type OverridesOf<Op, Parts extends LineTypeParts> = Op extends keyof Parts['overrides']
  ? Parts['overrides'][Op]
  : object;
type KindSpec<Own, K extends MissionParamKind> = K extends keyof Own
  ? Own[K]
  : K extends keyof typeof KIND_FIELDS
    ? (typeof KIND_FIELDS)[K]
    : never;

/** A parameter's specs as a list: one spec, or the several an override stores it as. */
type Listed<Spec> = Spec extends readonly unknown[] ? Spec : [Spec];

/** The field specs of parameters `P` under overrides `Own`, as {@link rowFields} builds them. */
type Specs<Own, P extends ParamKinds> = P extends readonly [
  infer A extends MissionParamKind,
  infer B extends MissionParamKind,
  ...infer Rest extends ParamKinds,
]
  ? `${A}+${B}` extends keyof Own
    ? [...Listed<Own[`${A}+${B}`]>, ...Specs<Own, Rest>]
    : A extends keyof Own
      ? [...Listed<KindSpec<Own, A>>, ...Specs<Own, readonly [B, ...Rest]>]
      : `${A}+${B}` extends keyof typeof PAIR_FIELDS
        ? [(typeof PAIR_FIELDS)[`${A}+${B}`], ...Specs<Own, Rest>]
        : [...Listed<KindSpec<Own, A>>, ...Specs<Own, readonly [B, ...Rest]>]
  : P extends readonly [infer A extends MissionParamKind]
    ? [...Listed<KindSpec<Own, A>>]
    : [];

type StoredOf<Spec> = Spec extends FieldSpec ? StoredValue<Spec['value']> : never;
type Defaulted = { readonly default: unknown };
type LeftOut = { readonly optional: true };
/** The always stored fields of specs `S`, each null while unfilled, the ones with a default, which a
 *  line may leave out, and the optional ones, which hold a value or are absent. */
type FieldValues<S extends readonly unknown[]> = {
  readonly [Spec in S[number] as Spec extends Defaulted | LeftOut
    ? never
    : Spec extends FieldSpec
      ? Spec['field']
      : never]: StoredOf<Spec> | null;
} & {
  readonly [Spec in S[number] as Spec extends Defaulted & FieldSpec
    ? Spec['field']
    : never]?: StoredOf<Spec> | null;
} & {
  readonly [Spec in S[number] as Spec extends LeftOut & FieldSpec ? Spec['field'] : never]?: StoredOf<Spec>;
};
type ListOf<Table, K> = K extends keyof Table ? (Table[K] extends readonly unknown[] ? Table[K] : []) : [];
type AddedTo<K, Parts extends LineTypeParts> = FieldValues<ListOf<Parts['added'], K>>;
type PickOf<K, Parts extends LineTypeParts> = K extends keyof Parts['picks'] ? Parts['picks'][K] : never;
/** The fields kind `K` stores that only pick its opcode. */
type PickedTo<K, Parts extends LineTypeParts> = FieldValues<
  PickOf<K, Parts> extends { readonly fields: infer F extends readonly unknown[] } ? F : []
>;
type Secondary<N, Spec> = [Spec] extends [never] ? never : Spec extends { readonly stores: N } ? never : N;
/** The opcodes of `R` whose kind stores another opcode's fields. */
type NotStored<R extends OpcodeRows, Parts extends LineTypeParts> = {
  [N in NameOf<R>]: Secondary<N, PickOf<KindName<N, Parts>, Parts>>;
}[NameOf<R>];
type Flat<T> = { [K in keyof T]: T[K] };
type TypedLine<K, Specs extends readonly unknown[], Parts extends LineTypeParts> = Flat<
  { readonly kind: K } & FieldValues<Specs> & PickedTo<K, Parts> & AddedTo<K, Parts>
>;

/**
 * The typed lines of the original's rows `R` but opcodes `Without`, under `Parts` as {@link lineTable}
 * reads them: a `kind`-tagged union of every kind's fields, each read off the opcode it stores.
 */
export type TypedLines<R extends OpcodeRows, Parts extends LineTypeParts, Without extends string = never> = {
  [N in Exclude<NameOf<R>, Without | NotStored<R, Parts>>]: TypedLine<
    KindName<N, Parts>,
    Specs<OverridesOf<N, Parts>, ParamsOf<RowOf<R, N>>>,
    Parts
  >;
}[Exclude<NameOf<R>, Without | NotStored<R, Parts>>];
/** The typed lines of the kinds that run another kind's opcode, by kind. */
type SharedLines<
  T extends Readonly<Record<string, { readonly fields: readonly unknown[] }>>,
  Parts extends LineTypeParts,
> = {
  [K in keyof T]: TypedLine<K, T[K]['fields'], Parts>;
}[keyof T];
/** The typed lines of our own kinds, by the goal or result `T` holds each under. */
type OwnLines<T extends Readonly<Record<string, readonly unknown[]>>, Parts extends LineTypeParts> = {
  [N in keyof T]: TypedLine<KindName<N, Parts>, T[N], Parts>;
}[keyof T];

/** The format's own parts. */
interface FormatParts {
  readonly overrides: typeof LINE_OVERRIDES;
  readonly names: typeof KIND_NAMES;
  readonly added: typeof ADDED_FIELDS;
  readonly picks: typeof LINE_PICKS;
}

/** Each line of `T` with the condition modifiers, one flat object per kind. */
type WithModifiers<T> = T extends unknown ? Flat<T & { readonly not?: true }> : never;
/** A condition of a rule; `not` holds where its kind's answer fails and fails where it holds. */
export type ConditionLine = WithModifiers<
  TypedLines<typeof MISSION_GOALS, FormatParts> | OwnLines<typeof OWN_GOAL_FIELDS, FormatParts>
>;
/** An action of a rule. */
export type ActionLine =
  | TypedLines<typeof MISSION_RESULTS, FormatParts, ResultNotRun>
  | OwnLines<typeof OWN_RESULT_FIELDS, FormatParts>
  | SharedLines<typeof SHARED_RESULT_KINDS, FormatParts>;

const NOT_RUN: ReadonlySet<string> = new Set(RESULTS_NOT_RUN);
const PARTS = { overrides: LINE_OVERRIDES, names: KIND_NAMES, added: ADDED_FIELDS, picks: LINE_PICKS };

const GOALS = lineTable<ConditionLine['kind'], MissionGoalName>(MISSION_GOALS, {
  ...PARTS,
  own: OWN_GOAL_FIELDS,
});
const RESULTS = lineTable<ActionLine['kind'], MissionResultName>(
  MISSION_RESULTS.filter(([name]) => !NOT_RUN.has(name)),
  { ...PARTS, own: OWN_RESULT_FIELDS, shared: SHARED_RESULT_KINDS },
);
/** The stored fields of every condition, by kind. */
export const GOAL_FIELDS = GOALS.fields;
/** The stored fields of every action, ours among them, by kind. */
export const RESULT_FIELDS = RESULTS.fields;
/** The goals and results each kind runs as, in the order {@link linePick} tries them: for a kind the
 *  original has, by the name its script spells the line by. */
export const GOAL_PICKS = GOALS.picks;
export const RESULT_PICKS = RESULTS.picks;
/** The kind each goal and result is stored as: what search finds a kind by. */
export const GOAL_KINDS = GOALS.kinds;
export const RESULT_KINDS = RESULTS.kinds;
/** The pick each goal and result is imported as: the importer's key. */
export const GOAL_IMPORTS = GOALS.imports;
export const RESULT_IMPORTS = RESULTS.imports;

type Line = Readonly<Record<string, unknown>>;

/** What a line of a list may carry beside its kind's fields, by name; each optional. */
type LineModifiers = Readonly<Record<string, z.ZodOptional>>;

/**
 * The schema of the lines of one list: every kind a strict object of its fields, a field `null` while
 * unfilled, after its kind the list's `modifiers`. A field with a default may be absent, and a parsed
 * line leaves out a field that holds its default, so a line written before the field and one written
 * with the default are one text. An optional field holds its value or is absent, and a field the
 * line's opcode does not read holds its default or is refused.
 */
export function lineSchema(
  fields: Readonly<Record<string, readonly LineField[]>>,
  picks: Readonly<Record<string, readonly LinePick[]>>,
  modifiers: LineModifiers = {},
) {
  const shapes = Object.entries(fields).map(([kind, list]) =>
    withinPercent(
      kind,
      list,
      withinSpan(
        list,
        withoutIgnored(
          list,
          picks[kind] ?? [],
          z.strictObject({
            kind: z.literal(kind),
            ...modifiers,
            ...Object.fromEntries(
              list.map((field) => {
                if (field.optional === true) return [field.name, LINE_VALUES[field.value].optional()];
                const value = LINE_VALUES[field.value].nullable();
                return [field.name, 'default' in field ? value.optional() : value];
              }),
            ),
          }),
        ),
      ),
    ),
  );
  const [first, ...others] = shapes;
  if (first === undefined) throw new Error('a list of lines has no kind');
  const lines = z.discriminatedUnion('kind', [first, ...others]);
  const defaulted = Object.values(fields).some((list) => list.some((field) => 'default' in field));
  if (!defaulted) return lines;
  const modifierNames = Object.keys(modifiers);
  return lines.transform((line: Line): Line => {
    const kept = (fields[String(line.kind)] ?? []).filter((field) => {
      const stored = line[field.name];
      if (field.optional === true) return stored !== undefined;
      if (!('default' in field)) return true;
      return stored !== undefined && !sameValue(stored, field.default);
    });
    const carried = modifierNames.filter((name) => line[name] !== undefined);
    return {
      kind: line.kind,
      ...Object.fromEntries(carried.map((name) => [name, line[name]])),
      ...Object.fromEntries(kept.map((field) => [field.name, line[field.name]])),
    };
  });
}

/** The opcodes of `picks` that may run `line`, by what the line alone tells: the kinds of group, which
 *  only the document tells, rule none out, and a place still unfilled is of no kind. */
function runningOf<Pick extends LinePick>(picks: readonly Pick[], line: Line): Pick[] {
  return picks.filter(
    (pick) =>
      Object.entries(pick.values).every(([name, value]) => sameValue(line[name] ?? null, value)) &&
      readsPlaces(pick, line),
  );
}

/** The fields of `line` no opcode of `picks` that may run it reads, of those an opcode ignores. While
 *  none may run it, as before its place is chosen, a field only the opcodes of one kind of place read
 *  waits for a place of that kind. */
function ignoredOf(picks: readonly LinePick[], line: Line): string[] {
  const running = runningOf(picks, line);
  const ignorable = [...new Set(picks.flatMap((pick) => pick.ignores ?? []))];
  const ignores = (pick: LinePick, name: string): boolean => pick.ignores?.includes(name) === true;
  if (running.length > 0) return ignorable.filter((name) => running.every((pick) => ignores(pick, name)));
  return ignorable.filter((name) => {
    const [first, ...others] = picks.filter((pick) => !ignores(pick, name));
    return others.every((pick) => sameValue(pick.placeKinds, first?.placeKinds));
  });
}

/** `shape`, the schema of the lines of fields `list` run by `picks`, refusing a field that holds
 *  another value than its default on a line whose opcodes ignore it ({@link ignoredOf}). */
function withoutIgnored<Shape extends z.ZodObject>(
  list: readonly LineField[],
  picks: readonly LinePick[],
  shape: Shape,
): Shape {
  const ignored = list.filter((field) => picks.some((pick) => pick.ignores?.includes(field.name) === true));
  let refined = shape;
  for (const field of ignored) {
    refined = refined.refine(
      (line: Line) => {
        const held = line[field.name];
        return (
          held === undefined || sameValue(held, field.default) || !ignoredOf(picks, line).includes(field.name)
        );
      },
      { message: IGNORED_REFUSAL, path: [field.name] },
    );
  }
  return refined;
}

/** `shape`, the schema of the lines of `kind`, refusing a hit point quantity in percent outside its
 *  bounds where the kind counts in a unit. Throws for a kind with a unit and no
 *  quantity in {@link HITPOINT_QUANTITIES}. */
function withinPercent<Shape extends z.ZodObject>(
  kind: string,
  list: readonly LineField[],
  shape: Shape,
): Shape {
  const unit = list.find((field) => field.value === 'hitpointUnit');
  if (unit === undefined) return shape;
  const quantity = HITPOINT_QUANTITIES[kind];
  if (quantity === undefined) throw new Error(`lines: ${kind} counts in a unit but names no quantity`);
  return shape.refine(
    (line: Line) => {
      const value = line[quantity];
      return (
        line[unit.name] !== PERCENT_UNIT ||
        typeof value !== 'number' ||
        (value >= HITPOINT_PERCENT_MIN && value <= HEALTH_SHARE_MAX_PCT)
      );
    },
    { message: PERCENT_REFUSAL, path: [quantity] },
  );
}

/** `shape`, refusing a line whose fewest seconds pass the seconds of its time; a time drawn from half
 *  its seconds has no fewest. */
function withinSpan<Shape extends z.ZodObject>(list: readonly LineField[], shape: Shape): Shape {
  const least = list.find((field) => field.value === 'minSeconds');
  const most = list.find((field) => field.value === TIME);
  if (least === undefined) return shape;
  if (most === undefined)
    throw new Error('lines: a fewest seconds stands without the seconds it draws up to');
  return shape.refine(
    (line: Line) => {
      const min = line[least.name];
      const max = line[most.name];
      return typeof min !== 'number' || typeof max !== 'number' || min <= max;
    },
    { message: MIN_SECONDS_REFUSAL, path: [least.name] },
  );
}

/** Whether two stored values are equal: scalars, or a value of several fields. */
function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** What a condition may carry beside its kind's fields: `not` turns its answer round. */
export const CONDITION_MODIFIERS = { not: z.literal(true).optional() } as const;

// The tables drive the shapes, so each built schema is asserted into the union its table describes.
export const ConditionLine = lineSchema(GOAL_FIELDS, GOAL_PICKS, CONDITION_MODIFIERS) as unknown as z.ZodType<
  ConditionLine,
  ConditionLine
>;
export const ActionLine = lineSchema(RESULT_FIELDS, RESULT_PICKS) as unknown as z.ZodType<
  ActionLine,
  ActionLine
>;

/** Whether a condition among `conditions` holds a time; a negated one waits for none. */
export function holdsTime(conditions: readonly ConditionLine[]): boolean {
  return conditions.some(
    (line) => line.not !== true && GOAL_FIELDS[line.kind].some((field) => field.value === TIME),
  );
}

/** Whether a condition among `conditions` waits for a seat's press of a button or answer to a question,
 *  which holds in the judging of that act alone ("Rule semantics" 38 and 39); a negated one waits for
 *  none. */
export function holdsPress(conditions: readonly ConditionLine[]): boolean {
  return conditions.some(
    (line) => (line.kind === 'buttonPressed' || line.kind === 'questionAnswered') && line.not !== true,
  );
}

const FIELDS_OF_KIND: Readonly<Record<string, readonly LineField[] | undefined>> = (() => {
  const tables: readonly Readonly<Record<string, readonly LineField[]>>[] = [
    GOAL_FIELDS,
    RESULT_FIELDS,
    NUMBER_SOURCE_FIELDS,
  ];
  const all: Record<string, readonly LineField[]> = {};
  for (const [kind, fields] of tables.flatMap((table) => Object.entries(table))) {
    // A line or a source names its kind alone, so a kind of two tables would make its fields ambiguous.
    if (kind in all) throw new Error(`${kind} is a kind of two tables`);
    all[kind] = fields;
  }
  return all;
})();

const PICKS_OF_KIND: Readonly<Record<string, readonly LinePick[] | undefined>> = {
  ...GOAL_PICKS,
  ...RESULT_PICKS,
};

/** The results that may run action `line` ({@link runningOf}); every result of its kind while none
 *  may yet. */
export function resultsOf(line: ActionLine): readonly MissionResultName[] {
  const picks = RESULT_PICKS[line.kind];
  const running = runningOf(picks, line);
  return (running.length === 0 ? picks : running).map((pick) => pick.opcode);
}

/** The fields of `line` its opcode does not read, which a document leaves out: the ends of a march
 *  for a group sent to a point. */
export function ignoredFields(line: ConditionLine | ActionLine): readonly string[] {
  return ignoredOf(PICKS_OF_KIND[line.kind] ?? [], line);
}

/** What holds typed fields: a line of a rule, or a number source in one of its fields. */
export type FieldHolder = ConditionLine | ActionLine | NumberSource;

/** Between the name of a field that holds a source and the name of a field of that source: `value.area`
 *  is the area of the source in field `value`. */
const FIELD_PATH = '.';

/** The path `name` of a field of a source as the field that holds the source and the rest; null for the
 *  plain name of a field. */
export function fieldPath(name: string): readonly [holder: string, inner: string] | null {
  const at = name.indexOf(FIELD_PATH);
  return at < 0 ? null : [name.slice(0, at), name.slice(at + FIELD_PATH.length)];
}

/** The path of field `inner` of the source field `holder` holds. */
export const innerField = (holder: string, inner: string): string => `${holder}${FIELD_PATH}${inner}`;

/** The field of `line` named `name`, by a path the field of a source it holds; undefined for none. */
export function fieldOf(line: FieldHolder, name: string): LineField | undefined {
  const path = fieldPath(name);
  if (path === null) return FIELDS_OF_KIND[line.kind]?.find((each) => each.name === name);
  const source = numberSourceOf((line as Line)[path[0]]);
  return source === undefined ? undefined : fieldOf(source, path[1]);
}

/** `line` with its fields holding `values`, by a path a field of a source it holds. */
export function withFields(line: Line, values: Readonly<Record<string, unknown>>): Line {
  const next: Record<string, unknown> = { ...line };
  for (const [name, value] of Object.entries(values)) {
    const path = fieldPath(name);
    const source = path === null ? undefined : numberSourceOf(next[path[0]]);
    if (path === null) next[name] = value;
    else if (source !== undefined) next[path[0]] = withFields(source, { [path[1]]: value });
  }
  return next;
}

/**
 * What a line or a source holds in a field, given as the field or by its name or path: its value, its
 * default where the line leaves it out, or null while unfilled. Undefined for an optional field the line
 * leaves out and for a name the line's kind has no field of.
 */
export function storedIn(line: FieldHolder, field: LineField | string): unknown {
  const path = typeof field === 'string' ? fieldPath(field) : null;
  if (path !== null) {
    const source = numberSourceOf((line as Line)[path[0]]);
    return source === undefined ? undefined : storedIn(source, path[1]);
  }
  const stored: Line = line;
  const known = typeof field === 'string' ? fieldOf(line, field) : field;
  if (known === undefined) return undefined;
  const value = stored[known.name];
  if (value !== undefined || known.optional === true) return value;
  return known.default ?? null;
}
