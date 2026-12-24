import {
  type GoalModifiers,
  type LiveParams,
  MEMBER_QUANTIFIERS,
  type MISSION_GOALS,
  type MISSION_RESULTS,
  type MissionGoal,
  type MissionGoalName,
  type MissionParamKind,
  type MissionResult,
  type MissionResultName,
  type NameOf,
  type ParamsOf,
  ROUTE_ENDS,
  type RowOf,
} from '@open-northland/data';
import { FIRST_BUILDING_STAGE } from './building.js';
import { ACTION_KINDS, CONDITION_KINDS } from './line-kinds.js';
import {
  COUNTED_OWN,
  type GroupKind,
  HALF_TIME_MIN_SECONDS,
  type LineValue,
  OWN_FORM,
  type PlaceValue,
  SHARE_WHOLE_PCT,
} from './line-values.js';
import { GROUP_KINDS } from './numbers.js';

/** A stored field: its name and what it holds. */
export interface FieldSpec {
  readonly field: string;
  readonly value: LineValue;
  /** What the field reads as when the line leaves it out. */
  readonly default?: unknown;
  /** The line may leave the field out, which then holds nothing. */
  readonly optional?: true;
}
/** A parameter of the original's row the game does not read: no field stores it, and a line lowers it
 *  as `lowered`. */
export interface UnreadSpec {
  readonly lowered: unknown;
}

/** The parameter kinds without a field of their own: the two that only ever come as a pair, a line's
 *  second seat, which every opcode names by its role, and a house's name, which its one opcode stores
 *  as a building's identity. */
type UnnamedKind = 'campaignId' | 'mapId' | 'otherPlayer' | 'houseName';

/** Each parameter kind's field, where neither a pair nor an override of the opcode applies. */
export const KIND_FIELDS = {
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
export const PAIR_FIELDS = {
  'tribeName+jobName': { field: 'figure', value: 'figure' },
  'point+range': { field: 'area', value: 'area' },
  'campaignId+mapId': { field: 'map', value: 'map' },
} as const satisfies Record<string, FieldSpec>;

type OpcodeTables = readonly [...typeof MISSION_GOALS, ...typeof MISSION_RESULTS];
type OpcodeName = NameOf<OpcodeTables>;
export type ParamKinds = readonly MissionParamKind[];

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
export const LINE_OVERRIDES = {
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
export const KIND_NAMES = { ...CONDITION_KINDS, ...ACTION_KINDS } as const;
type FormatKind = (typeof KIND_NAMES)[keyof typeof KIND_NAMES];

/** A field of a line of our own, or one we add to a kind: it names the parameter the game reads it as,
 *  or the two an area's node and range are read as. */
export interface OwnField<Param extends string = string> extends FieldSpec {
  /** The kinds of group a field of any of several takes. */
  readonly groups?: readonly GroupKind[];
  readonly into: Param | readonly [Param, Param];
}
/** A field added to a kind that maps already hold: absent, it reads as `default`, which reproduces
 *  what the kind did before the field. */
export interface AddedField<Param extends string = string> extends OwnField<Param> {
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
export const OWN_GOAL_FIELDS = {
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
  PeaceHolds: [],
  ButtonPressed: [BUTTON, { field: 'seat', value: 'seat', into: 'player' }],
  QuestionAnswered: [
    QUESTION,
    { field: 'answer', value: 'questionAnswer', into: 'answer' },
    { field: 'seat', value: 'seat', into: 'player' },
  ],
} as const satisfies OwnFields<MissionGoalName, NameOf<typeof MISSION_GOALS>>;
export const OWN_RESULT_FIELDS = {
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
  TurnHumansIntoAnimals: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'form', value: 'speciesForm', into: 'tribe' },
  ],
  TurnAnimalsIntoHumans: [{ field: 'people', value: 'people', into: 'humanId' }],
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
export interface SharedKind {
  readonly runs: string;
  readonly fields: readonly OwnField[];
}

/** The action kinds that run another kind's result: a chest `SetLandscape` lays, whose size is the
 *  chest's contents type. */
export const SHARED_RESULT_KINDS = {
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
export const ADDED_FIELDS = {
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
export interface PickRule<Opcode extends string = string> {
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
export const LINE_PICKS = {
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
  /** A species form turns people into animals or monsters; the own form turns them back. */
  transformPeople: {
    stores: 'TurnHumansIntoAnimals',
    picks: [
      { opcode: 'TurnAnimalsIntoHumans', values: { form: OWN_FORM } },
      { opcode: 'TurnHumansIntoAnimals' },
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
