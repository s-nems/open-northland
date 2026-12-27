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
  HEALTH_COMPARISONS,
  HOUSE_LANDSCAPE_OVERLAY_SLOTS,
  INFO_COUNT_ENEMIES,
  Int32,
  LOGIC_SOUND_NAMES,
  MAP_WEATHER_DENSITY_FULL,
  MAX_FISH_PER_SWARM,
  MEMBER_QUANTIFIERS,
  MISSION_GUI_MARKERS,
  MISSION_INFO_LINES,
  MISSION_QUESTION_MAX_ANSWERS,
  MISSION_WEATHER_DENSITY_SCALE,
  PlacedHitpoints,
  PlacedScalePct,
  ROUTE_ENDS,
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
import { BuildingStage } from './building.js';
import type { Group } from './document.js';
import { Figure, Identity } from './identity.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  type MaskTable,
  maskName,
  maskNameList,
  PERSON_TRAITS,
} from './masks.js';
import { GROUP_KINDS, NumberSource, SourcedCount, SourcedInt } from './numbers.js';
import { RuleSeat, THIS_SEAT } from './seats.js';

/** What a counting info line counts at rest: the units of the seat that reads the line, as the
 *  original counts. */
export const COUNTED_OWN = 'own';
/** What a counting info line counts in place of its reader's own units: those of the seats at enemy
 *  stance with the reader. */
export const COUNTED_ENEMIES = INFO_COUNT_ENEMIES;
/** The form that turns a shapeshifted person back into their own body. */
export const OWN_FORM = 'ownForm';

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
const HITPOINT_UNITS = ['points', 'percent'] as const;
export type HitpointUnit = (typeof HITPOINT_UNITS)[number];
/** The least a hit point line counts in percent: some of each target's pool. */
export const HITPOINT_PERCENT_MIN = 1;
/** The fewest seconds of a random time that draws as the original does, from half its seconds. */
export const HALF_TIME_MIN_SECONDS = 0;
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
  /** The form a shapeshift gives: an animal or monster species, or the person's own form to return. */
  speciesForm: z.union([z.literal(OWN_FORM), ContentName]),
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
export type GroupKind = Group['kind'];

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
/** What a filled field of `Value` holds. */
export type StoredValue<Value extends LineValue> = z.output<(typeof LINE_VALUES)[Value]>;

/** The kinds of place a field of several holds, by its value, each the value of a field of that one
 *  kind: an opcode that reads the field as one of them runs the lines that name such a place. */
export const PLACE_UNIONS = { pointOrRoute: ['point', 'route'] } as const satisfies Partial<
  Record<LineValue, readonly LineValue[]>
>;
export type PlaceValue = (typeof PLACE_UNIONS)[keyof typeof PLACE_UNIONS][number];
