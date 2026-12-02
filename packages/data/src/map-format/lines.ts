import { z } from 'zod';
import {
  MISSION_GOALS,
  MISSION_RESULTS,
  type MissionGoalName,
  type MissionResultName,
  type NameOf,
  type OpcodeRow,
  type ParamsOf,
  RESULTS_NOT_RUN,
  type ResultNotRun,
  type RowOf,
} from '../missions/opcodes.js';
import { MISSION_PARAMS, type MissionParamKind } from '../missions/params.js';
import { MISSION_GUI_MARKERS, MISSION_INFO_LINES, MISSION_WEATHER_DENSITY_SCALE } from '../missions/slots.js';
import { SubMapId } from '../schema/maps/ids.js';
import { MAP_WEATHER_DENSITY_FULL } from '../schema/maps/script.js';
import { Amount, ContentName, Count, Int32, Stance } from '../schema/maps/values.js';
import {
  AreaId,
  CampaignPair,
  GroupId,
  PageId,
  PointId,
  RuleId,
  SignalId,
  SquareId,
  seatOr,
  TextId,
  TributeId,
} from './ids.js';
import { ACTION_KINDS, CONDITION_KINDS } from './line-kinds.js';
import {
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  maskName,
  maskNameList,
  PERSON_TRAITS,
} from './masks.js';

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

/** A group, or `untagged`: everything of the group's kind never given a group, of every player. */
const GroupRef = z.union([GroupId, z.literal('untagged')]);
/** The group a line gives what it makes or marks, or `none`: it gives no group and takes any away. */
const NewGroup = z.union([GroupId, z.literal('none')]);

/** What a typed line's field holds, by the name its field table gives it; every field is also null
 *  while unfilled. */
export const LINE_VALUES = {
  /** A seat; `wild` stands for script player 20, which the game reads there as no seat. */
  seat: seatOr('wild'),
  /** A seat; `wild` is script player 20, the owner of wild animals. */
  wildSeat: seatOr('wild'),
  /** A seat; `every` is script player 20, every existing player. */
  everySeat: seatOr('every'),
  /** A civilization, monster or animal species. */
  tribe: ContentName,
  job: ContentName,
  vehicleType: ContentName,
  good: ContentName,
  houseType: ContentName,
  /** A `[GfxHouse]` EditName; the line's `level` picks the building on its chain. */
  house: ContentName,
  /** A `[GfxLandscape]` EditName. */
  landscape: ContentName,
  point: PointId,
  /** Where a marker points, or `clear`: the marker is taken away. */
  pointOrClear: z.union([PointId, z.literal('clear')]),
  area: AreaId,
  /** An area, or `wholeMap`: the one way to reveal everything. */
  areaOrWholeMap: z.union([AreaId, z.literal('wholeMap')]),
  square: SquareId,
  /** Hexes. */
  range: Count,
  seconds: Count,
  people: GroupRef,
  vehicles: GroupRef,
  buildings: GroupRef,
  animals: GroupRef,
  newPeople: NewGroup,
  /** As `newPeople`, or `keep`: the people keep the groups they have. */
  newPeopleOrKeep: z.union([GroupId, z.literal('none'), z.literal('keep')]),
  newVehicles: NewGroup,
  newBuildings: NewGroup,
  newAnimals: NewGroup,
  rule: RuleId,
  text: TextId,
  page: PageId,
  tribute: TributeId,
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
  /** How many a condition asks for: at least one. */
  atLeastOne: Amount,
  /** The most a line takes, or `all`. */
  limit: z.union([Amount, z.literal('all')]),
  weather: z.enum(LINE_WEATHERS),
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
} satisfies Record<string, z.ZodType>;
export type LineValue = keyof typeof LINE_VALUES;

/** What a field names by id, by the value it holds: a place, a group of a kind, or a rule, text, page,
 *  tribute, signal or sub-map. */
export type LineTarget =
  | 'place'
  | 'people'
  | 'vehicles'
  | 'buildings'
  | 'animals'
  | 'rule'
  | 'text'
  | 'page'
  | 'tribute'
  | 'signal'
  | 'subMap';

export const LINE_TARGETS: Readonly<Partial<Record<LineValue, LineTarget>>> = {
  point: 'place',
  pointOrClear: 'place',
  area: 'place',
  areaOrWholeMap: 'place',
  square: 'place',
  people: 'people',
  vehicles: 'vehicles',
  buildings: 'buildings',
  animals: 'animals',
  newPeople: 'people',
  newPeopleOrKeep: 'people',
  newVehicles: 'vehicles',
  newBuildings: 'buildings',
  newAnimals: 'animals',
  rule: 'rule',
  text: 'text',
  page: 'page',
  tribute: 'tribute',
  signal: 'signal',
  map: 'subMap',
};
/** The values a reference field holds in place of an id. */
export const NAMED_FORMS: ReadonlySet<unknown> = new Set(['untagged', 'none', 'keep', 'wholeMap', 'clear']);
/** The line values that hold a seat. */
export const SEAT_VALUES: ReadonlySet<LineValue> = new Set(['seat', 'wildSeat', 'everySeat']);
/** The field value of a time condition. */
const TIME: LineValue = 'seconds';

type Stored<Value extends LineValue> = z.output<(typeof LINE_VALUES)[Value]>;

/** A stored field: its name and what it holds. */
interface FieldSpec {
  readonly field: string;
  readonly value: LineValue;
}

/** The parameter kinds without a field of their own: the two that only ever come as a pair, and a
 *  line's second seat, which every opcode names by its role. */
type UnnamedKind = 'campaignId' | 'mapId' | 'otherPlayer';

/** Each parameter kind's field, where neither a pair nor an override of the opcode applies. */
const KIND_FIELDS = {
  player: { field: 'seat', value: 'seat' },
  tribeName: { field: 'tribe', value: 'tribe' },
  jobName: { field: 'job', value: 'job' },
  vehicleTypeName: { field: 'vehicleType', value: 'vehicleType' },
  goodName: { field: 'good', value: 'good' },
  houseTypeName: { field: 'houseType', value: 'houseType' },
  houseName: { field: 'house', value: 'house' },
  landscapeName: { field: 'object', value: 'landscape' },
  point: { field: 'point', value: 'point' },
  range: { field: 'range', value: 'range' },
  humanId: { field: 'people', value: 'people' },
  otherHumanId: { field: 'otherPeople', value: 'people' },
  vehicleId: { field: 'vehicles', value: 'vehicles' },
  otherVehicleId: { field: 'otherVehicles', value: 'vehicles' },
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
  /** A logic sound type of the data pack's sound bank. */
  soundId: { field: 'sound', value: 'count' },
  index: { field: 'index', value: 'integer' },
  extra: { field: 'extra', value: 'integer' },
} as const satisfies Record<Exclude<MissionParamKind, UnnamedKind>, FieldSpec>;

/** Two adjacent parameters that one field stands for, in every opcode. */
const PAIR_FIELDS = {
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
    readonly [S in Slot<ParamsOf<RowOf<OpcodeTables, Op>>>]?: FieldSpec;
  };
};

const ANIMALS = { field: 'animals', value: 'animals' } as const;
const NEW_PEOPLE = { field: 'people', value: 'newPeople' } as const;
const NEW_VEHICLES = { field: 'vehicles', value: 'newVehicles' } as const;
const NEW_BUILDINGS = { field: 'buildings', value: 'newBuildings' } as const;
const WILD_SEAT = { field: 'seat', value: 'wildSeat' } as const;
const EVERY_SEAT = { field: 'seat', value: 'everySeat' } as const;
/** The seat a stance, a tribute or a handover goes from, and the one it goes to. */
const FROM = { field: 'from', value: 'seat' } as const;
const TO = { field: 'to', value: 'seat' } as const;
const SEAT_PAIR = { player: FROM, otherPlayer: TO } as const;
/** How many heads or things a counting line asks for or makes. */
const COUNT = { field: 'count', value: 'count' } as const;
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
/** A `vertexcolors` palette row of the data pack. */
const TINT = { field: 'tint', value: 'count' } as const;
/** The reward categories a chest draws from (`CHEST_CONTENTS`). */
const CHEST_FIELD = { field: 'chestContents', value: 'chestContents' } as const;
const STEP = { field: 'step', value: 'count' } as const;
const HITPOINTS = { field: 'hitpoints', value: 'count' } as const;
/** Whether the goods go to the seat's houses first; the line's `seat` matters only then. */
const HOUSES_FIRST = { field: 'housesFirst', value: 'flag' } as const;
const SEPARATE_MAP = { field: 'map', value: 'separateMap' } as const;

/**
 * Opcodes that use a generic parameter kind for something else, and so store it renamed, retyped or
 * merged; goals first, each table in its order. An override names an opcode and a parameter of its
 * row, or the compiler refuses it.
 */
const LINE_OVERRIDES = {
  BuildVehicles: { amount: AT_LEAST_ONE, vehicleId: NEW_VEHICLES },
  BuildHumans: { amount: AT_LEAST_ONE, humanId: { field: 'people', value: 'newPeopleOrKeep' } },
  BuildHouses: { amount: AT_LEAST_ONE, objectId: NEW_BUILDINGS },
  HumansWithHome: { amount: AT_LEAST_ONE },
  NumberOfSoldiers: { amount: AT_LEAST_ONE },
  Population: { amount: AT_LEAST_ONE },
  AnimalsDied: { objectId: ANIMALS },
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
  NumberOfGoodsTraded: { otherPlayer: { field: 'partner', value: 'seat' } },
  NumberOfSoldiersNearPos: { amount: COUNT },
  NumberOfCivilainsNearPos: { amount: COUNT },
  NumberOfHousesInArea: { amount: COUNT },
  NumberOfVehiclesInArea: { amount: COUNT },
  FindAnimals: { objectId: ANIMALS },
  HumanAttachedToWorkHouse: { amount: AT_LEAST_ONE },
  CheckNumberOfWildAnimals: { tribeName: SPECIES, amount: AT_LEAST_ONE },
  NumberOfAnimals: { player: WILD_SEAT, tribeName: SPECIES, amount: AT_LEAST_ONE },
  NumberOfAnimalsInArea: { player: WILD_SEAT, tribeName: SPECIES, amount: AT_LEAST_ONE },

  SetHuman: { humanId: NEW_PEOPLE },
  SetVehicle: { vehicleId: NEW_VEHICLES },
  SetHouse: { objectId: NEW_BUILDINGS },
  SetLandscape: {
    level: { field: 'size', value: 'landscapeSize' },
    flag: { field: 'force', value: 'flag' },
  },
  AllowMap: { 'campaignId+mapId': SEPARATE_MAP },
  ExploreArea: { 'point+range': { field: 'area', value: 'areaOrWholeMap' } },
  SetExternalFlag: { flag: { field: 'raised', value: 'flag' } },
  SetDiplomacy: SEAT_PAIR,
  ChangePlayerPlayerId: SEAT_PAIR,
  CreateTribute: SEAT_PAIR,
  ChangePlayerIdInArea: SEAT_PAIR,
  SetVisible: { flag: { field: 'visible', value: 'flag' } },
  SetImportHumanFlag: { flag: { field: 'marked', value: 'flag' } },
  SetDiplomacyNotChangeableFlag: {
    player: { field: 'a', value: 'seat' },
    otherPlayer: { field: 'b', value: 'seat' },
    flag: { field: 'locked', value: 'flag' },
  },
  '1 Open/0 CloseWallGate': { flag: { field: 'open', value: 'flag' } },
  /** A campaign film by its number. */
  'Mission quit and play video': { amount: { field: 'film', value: 'count' } },
  SetPlayerBehaviourFlag: { amount: BEHAVIOUR, flag: ACTIVE },
  SetHumanBehaviourFlag: { amount: BEHAVIOUR, flag: ACTIVE },
  SetRandomChestOnRandomPos: { amount: CHEST_FIELD },
  SetAnimal: {
    player: WILD_SEAT,
    tribeName: SPECIES,
    /** The original's row holds the animal's age under its job kind. */
    jobName: { field: 'age', value: 'job' },
    objectId: { field: 'animals', value: 'newAnimals' },
    behaviourFlags: { field: 'behavior', value: 'animalTraits' },
  },
  RemoveAnimals: { objectId: ANIMALS },
  ChangeHumanObjectIdInArea: { humanId: NEW_PEOPLE },
  SetGuiMarker: {
    objectId: { field: 'marker', value: 'marker' },
    point: { field: 'point', value: 'pointOrClear' },
  },
  SetWeather: {
    'point+range': { field: 'square', value: 'square' },
    flag: { field: 'weather', value: 'weather' },
    amount: { field: 'density', value: 'density' },
  },
  /** True follows the person with the camera without selecting them. */
  SelectHuman: { flag: { field: 'followOnly', value: 'flag' } },
  AddGoodsToMapArea: { flag: HOUSES_FIRST },
  RemoveGoodsFromMapArea: { flag: HOUSES_FIRST },
  ChangeMissionIdOfHumanInRange: { humanId: NEW_PEOPLE },
  ChangeMissionIdOfPlayer: { humanId: NEW_PEOPLE },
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
    otherPlayer: { field: 'to', value: 'wildSeat' },
  },
  RemoveHPsOfHousesInArea: { amount: HITPOINTS },
  SetHumanX: { humanId: NEW_PEOPLE, amount: COUNT },
  RemoveHPsOfHousesInAreaX: { amount: HITPOINTS },
  /** An overlay slot of the house's graphics. */
  SetHouseOverlayState: {
    extra: { field: 'overlay', value: 'count' },
    flag: { field: 'shown', value: 'flag' },
  },
  SetHouseBuildForbiddenArea: { flag: { field: 'forbidden', value: 'flag' } },
  SetHouseBehaviourFlag: { index: { field: 'trait', value: 'buildingTrait' }, flag: ACTIVE },
  ChangeMissionIdOfVehiclesInRange: { vehicleId: NEW_VEHICLES },
  RemoveVehiclesWithMissionId: { flag: { field: 'withCrew', value: 'flag' } },
  SetImportLandscapeMarker: { flag: PLACED },
  SetVertexColorOnLand: { amount: TINT },
  ChangeMissionIdOfPlayersVehiclesOnContinent: { vehicleId: NEW_VEHICLES },
  ChangeMissionIdOfVehicles: { index: { field: 'toVehicles', value: 'newVehicles' } },
  SetRandomChestOnPosition: { amount: CHEST_FIELD },
  SetMapAreaMarker: { flag: PLACED, index: STEP },
  SetMapAreaMarkerMagic: { flag: PLACED, index: STEP },
} as const satisfies Overrides;

/** The kind the document names each goal and result by, named by the format's own scheme. */
const KIND_NAMES = { ...CONDITION_KINDS, ...ACTION_KINDS } as const;
type KindName<N> = N extends keyof typeof KIND_NAMES ? (typeof KIND_NAMES)[N] : never;

/** A field of a line of our own, or one we add to a kind: it names the parameter the game reads it as. */
interface OwnField extends FieldSpec {
  readonly into: string;
}
/** A field added to a kind that maps already hold: absent, it reads as `default`, which reproduces
 *  what the kind did before the field. */
interface AddedField extends OwnField {
  readonly default: unknown;
}

/** The fields of the goals and results of our own, which no row of the original's tables gives. */
const OWN_GOAL_FIELDS = {
  False: [],
} as const satisfies Readonly<
  Record<Exclude<MissionGoalName, NameOf<typeof MISSION_GOALS>>, readonly OwnField[]>
>;
const OWN_RESULT_FIELDS = {
  EquipHumans: [
    { field: 'people', value: 'people', into: 'humanId' },
    { field: 'good', value: 'good', into: 'good' },
  ],
} as const satisfies Readonly<
  Record<Exclude<MissionResultName, NameOf<typeof MISSION_RESULTS>>, readonly OwnField[]>
>;

/**
 * The fields added to kinds after their first release, by kind, after the kind's own. Each is
 * optional with a default: a document written before the field is one written with the default.
 */
const ADDED_FIELDS = {} as const satisfies Readonly<Record<string, readonly AddedField[]>>;

/** One stored field of a typed line. */
export interface LineField {
  readonly name: string;
  readonly value: LineValue;
  /** The parameters of the line the game runs that it stands for: one, or two merged. */
  readonly into: readonly string[];
  /** What the field reads as when the line leaves it out; a field without one is always stored. */
  readonly default?: unknown;
}

/** The stored fields of each kind of one list, the opcode the game runs each kind as, and the kind
 *  every opcode is stored as: two opcodes the game runs alike are one kind, run as the first. */
export interface LineTable<Name extends string, Opcode extends string> {
  readonly fields: Readonly<Record<Name, readonly LineField[]>>;
  readonly opcodes: Readonly<Record<Name, Opcode>>;
  readonly kinds: Readonly<Record<Opcode, Name>>;
}

/** What {@link lineTable} builds a table from besides the original's rows. */
export interface LineTableParts {
  /** By opcode name, then by parameter kind or `first+second` pair. */
  readonly overrides: {
    readonly [op: string]: { readonly [slot: string]: FieldSpec | undefined } | undefined;
  };
  /** The kind each opcode is stored as; an opcode without one keeps its name. */
  readonly names: { readonly [op: string]: string | undefined };
  readonly own: { readonly [name: string]: readonly OwnField[] };
  readonly added: { readonly [name: string]: readonly AddedField[] | undefined };
}

/** Whether two kinds store the same fields into the same parameters, in whatever order. */
function sameFields(a: readonly LineField[], b: readonly LineField[]): boolean {
  const said = (list: readonly LineField[]) => list.map((field) => JSON.stringify(field)).sort();
  return said(a).join() === said(b).join();
}

function ownField({ field, value, into, ...rest }: OwnField & { readonly default?: unknown }): LineField {
  return { name: field, value, into: [into], ...('default' in rest ? { default: rest.default } : {}) };
}

/**
 * The stored fields of every kind: those of the original's `rows` in parameter order, where a pair
 * the opcode's overrides or {@link PAIR_FIELDS} name becomes one field and every other parameter takes
 * its override or its kind's field; then the kinds of our own; each kind followed by the fields added
 * to it. Two opcodes named as one kind are that kind where their fields are the same, in any order.
 * Throws when two fields of one kind share a name, a paired parameter stands alone, a second seat has
 * no role, or two kinds of other fields share a name.
 */
export function lineTable<Name extends string, Opcode extends string>(
  rows: readonly OpcodeRow[],
  parts: LineTableParts,
): LineTable<Name, Opcode> {
  const pairs: Readonly<Record<string, FieldSpec | undefined>> = PAIR_FIELDS;
  const kinds: Readonly<Record<string, FieldSpec | undefined>> = KIND_FIELDS;
  const params: Readonly<Record<string, { readonly field: string } | undefined>> = MISSION_PARAMS;
  const fields: Record<string, readonly LineField[]> = {};
  const opcodes: Record<string, string> = {};
  const kindOf: Record<string, string> = {};
  const put = (name: string, opcode: string, list: readonly LineField[]): void => {
    const all = [...list, ...(parts.added[name] ?? []).map(ownField)];
    for (const [at, field] of all.entries()) {
      if (all.findIndex((other) => other.name === field.name) !== at)
        throw new Error(`${name}: two parameters store as ${field.name}`);
    }
    kindOf[opcode] = name;
    const first = fields[name];
    if (first === undefined) {
      fields[name] = all;
      opcodes[name] = opcode;
    } else if (!sameFields(first, all)) throw new Error(`two kinds are named ${name}`);
  };
  for (const [op, ...kindsOfRow] of rows) {
    const own = parts.overrides[op] ?? {};
    const list: LineField[] = [];
    for (let at = 0; at < kindsOfRow.length; ) {
      const kind = kindsOfRow[at];
      const next = kindsOfRow[at + 1];
      if (kind === undefined) break;
      const pair = next === undefined ? undefined : `${kind}+${next}`;
      const paired = pair === undefined ? undefined : (own[pair] ?? pairs[pair]);
      const spec = paired ?? own[kind] ?? kinds[kind];
      if (spec === undefined) throw new Error(`${op}: ${kind} stands without its pair or its role`);
      const taken = paired === undefined || next === undefined ? [kind] : [kind, next];
      const into = taken.map((each) => params[each]?.field ?? each);
      list.push({ name: spec.field, value: spec.value, into });
      at += taken.length;
    }
    put(parts.names[op] ?? op, op, list);
  }
  for (const [op, list] of Object.entries(parts.own)) put(parts.names[op] ?? op, op, list.map(ownField));
  // Every row and every kind of our own wrote the entry of its name.
  return { fields, opcodes, kinds: kindOf } as LineTable<Name, Opcode>;
}

type OverridesOf<Op> = Op extends keyof typeof LINE_OVERRIDES ? (typeof LINE_OVERRIDES)[Op] : object;
type KindSpec<Own, K extends MissionParamKind> = K extends keyof Own
  ? Own[K]
  : K extends keyof typeof KIND_FIELDS
    ? (typeof KIND_FIELDS)[K]
    : never;

/** The field specs of parameters `P` under overrides `Own`, as {@link lineTable} builds them. */
type Specs<Own, P extends ParamKinds> = P extends readonly [
  infer A extends MissionParamKind,
  infer B extends MissionParamKind,
  ...infer Rest extends ParamKinds,
]
  ? `${A}+${B}` extends keyof Own
    ? [Own[`${A}+${B}`], ...Specs<Own, Rest>]
    : `${A}+${B}` extends keyof typeof PAIR_FIELDS
      ? [(typeof PAIR_FIELDS)[`${A}+${B}`], ...Specs<Own, Rest>]
      : [KindSpec<Own, A>, ...Specs<Own, readonly [B, ...Rest]>]
  : P extends readonly [infer A extends MissionParamKind]
    ? [KindSpec<Own, A>]
    : [];

type StoredOf<Spec> = Spec extends FieldSpec ? Stored<Spec['value']> : never;
/** The always stored fields of specs `S`, each null while unfilled, and the optional ones with a default. */
type FieldValues<S extends readonly unknown[]> = {
  readonly [Spec in S[number] as Spec extends AddedField
    ? never
    : Spec extends FieldSpec
      ? Spec['field']
      : never]: StoredOf<Spec> | null;
} & {
  readonly [Spec in S[number] as Spec extends AddedField ? Spec['field'] : never]?: StoredOf<Spec> | null;
};
type AddedTo<N> = N extends keyof typeof ADDED_FIELDS ? FieldValues<(typeof ADDED_FIELDS)[N]> : object;
type Flat<T> = { [K in keyof T]: T[K] };

/** The typed lines of the original's table `R` but its opcodes `Without`: a `kind`-tagged union of
 *  every kind's fields. */
type OriginalLines<R extends readonly OpcodeRow[], Without extends string = never> = {
  [N in Exclude<NameOf<R>, Without>]: Flat<
    { readonly kind: KindName<N> } & FieldValues<Specs<OverridesOf<N>, ParamsOf<RowOf<R, N>>>> &
      AddedTo<KindName<N>>
  >;
}[Exclude<NameOf<R>, Without>];
/** The typed lines of our own kinds, by the goal or result `T` holds each under. */
type OwnLines<T extends Readonly<Record<string, readonly unknown[]>>> = {
  [N in keyof T]: Flat<{ readonly kind: KindName<N> } & FieldValues<T[N]> & AddedTo<KindName<N>>>;
}[keyof T];

/** A condition of a rule. */
export type ConditionLine = OriginalLines<typeof MISSION_GOALS> | OwnLines<typeof OWN_GOAL_FIELDS>;
/** An action of a rule. */
export type ActionLine =
  | OriginalLines<typeof MISSION_RESULTS, ResultNotRun>
  | OwnLines<typeof OWN_RESULT_FIELDS>;

const NOT_RUN: ReadonlySet<string> = new Set(RESULTS_NOT_RUN);

const GOALS = lineTable<ConditionLine['kind'], MissionGoalName>(MISSION_GOALS, {
  overrides: LINE_OVERRIDES,
  names: KIND_NAMES,
  own: OWN_GOAL_FIELDS,
  added: ADDED_FIELDS,
});
const RESULTS = lineTable<ActionLine['kind'], MissionResultName>(
  MISSION_RESULTS.filter(([name]) => !NOT_RUN.has(name)),
  { overrides: LINE_OVERRIDES, names: KIND_NAMES, own: OWN_RESULT_FIELDS, added: ADDED_FIELDS },
);
/** The stored fields of every condition, by kind. */
export const GOAL_FIELDS = GOALS.fields;
/** The stored fields of every action, ours among them, by kind. */
export const RESULT_FIELDS = RESULTS.fields;
/** The goal or result the game runs each kind as: for a kind the original has, the name its script
 *  spells the line by. */
export const GOAL_OPCODES = GOALS.opcodes;
export const RESULT_OPCODES = RESULTS.opcodes;
/** The kind each goal and result is stored as: the importer's key, and what search finds a kind by. */
export const GOAL_KINDS = GOALS.kinds;
export const RESULT_KINDS = RESULTS.kinds;

type Line = Readonly<Record<string, unknown>>;

/**
 * The schema of the lines of one list: every kind a strict object of its fields, a field `null` while
 * unfilled. A field with a default may be absent, and a parsed line leaves out a field that holds
 * its default, so a line written before the field and one written with the default are one text.
 */
export function lineSchema(fields: Readonly<Record<string, readonly LineField[]>>) {
  const shapes = Object.entries(fields).map(([kind, list]) =>
    z.strictObject({
      kind: z.literal(kind),
      ...Object.fromEntries(
        list.map((field) => {
          const value = LINE_VALUES[field.value].nullable();
          return [field.name, 'default' in field ? value.optional() : value];
        }),
      ),
    }),
  );
  const [first, ...others] = shapes;
  if (first === undefined) throw new Error('a list of lines has no kind');
  const lines = z.discriminatedUnion('kind', [first, ...others]);
  const defaulted = Object.values(fields).some((list) => list.some((field) => 'default' in field));
  if (!defaulted) return lines;
  return lines.transform((line: Line): Line => {
    const kept = (fields[String(line.kind)] ?? []).filter((field) => {
      const stored = line[field.name];
      if (!('default' in field)) return true;
      return stored !== undefined && !sameValue(stored, field.default);
    });
    return { kind: line.kind, ...Object.fromEntries(kept.map((field) => [field.name, line[field.name]])) };
  });
}

/** Whether two stored values are equal: scalars, or the number pair of a separate map. */
function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

// The tables drive the shapes, so each built schema is asserted into the union its table describes.
export const ConditionLine = lineSchema(GOAL_FIELDS) as unknown as z.ZodType<ConditionLine, ConditionLine>;
export const ActionLine = lineSchema(RESULT_FIELDS) as unknown as z.ZodType<ActionLine, ActionLine>;

/** Whether a condition among `conditions` holds a time. */
export function holdsTime(conditions: readonly ConditionLine[]): boolean {
  return conditions.some((line) => GOAL_FIELDS[line.kind].some((field) => field.value === TIME));
}

const BOTH_LISTS: Readonly<Record<string, readonly LineField[] | undefined>> = (() => {
  const shared = Object.keys(GOAL_FIELDS).find((kind) => kind in RESULT_FIELDS);
  // A line names its kind alone, so a kind of both lists would make its fields ambiguous.
  if (shared !== undefined) throw new Error(`${shared} is a condition and an action`);
  return { ...GOAL_FIELDS, ...RESULT_FIELDS };
})();

/**
 * What a line holds in a field, given as the field or by its name: its value, its default where the
 * line leaves it out, or null while unfilled. Undefined for a name the line's kind has no field of.
 */
export function storedIn(line: ConditionLine | ActionLine, field: LineField | string): unknown {
  const stored: Line = line;
  const known =
    typeof field === 'string' ? BOTH_LISTS[line.kind]?.find((each) => each.name === field) : field;
  if (known === undefined) return undefined;
  const value = stored[known.name];
  return value === undefined ? (known.default ?? null) : value;
}
