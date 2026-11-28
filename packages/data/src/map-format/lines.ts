import { z } from 'zod';
import {
  GAME_RESULTS,
  MISSION_GOALS,
  type NameOf,
  type OpcodeRow,
  type ParamsOf,
  type RowOf,
} from '../missions/opcodes.js';
import type { MissionParamKind } from '../missions/params.js';
import { MISSION_GUI_MARKERS, MISSION_INFO_LINES } from '../missions/slots.js';
import {
  AreaId,
  CampaignPair,
  GroupId,
  PageId,
  PointId,
  RuleId,
  SignalId,
  SquareId,
  SubMapId,
  seatOr,
  TextId,
  TributeId,
} from './ids.js';
import { ContentName, Count, Int32, Mask, Stance } from './values.js';

const MASK_BITS = 32;

const Untagged = z.literal('untagged');
/** A group, or `untagged`: everything of the group's kind never given a group, of every player. */
const GroupRef = z.union([GroupId, Untagged]);

/** What a typed line's field holds, by the name its field table gives it. */
const LINE_VALUES = {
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
  area: AreaId,
  /** An area, or `wholeMap`, which the game reveals for any zero in the point or range. */
  areaOrWholeMap: z.union([AreaId, z.literal('wholeMap')]),
  square: SquareId,
  /** Hexes. */
  range: Count,
  seconds: Count,
  people: GroupRef,
  /** As `people`, or `keep`: count the people without putting them into a group. */
  peopleOrKeep: z.union([GroupId, Untagged, z.literal('keep')]),
  vehicles: GroupRef,
  buildings: GroupRef,
  animals: GroupRef,
  rule: RuleId,
  text: TextId,
  page: PageId,
  tribute: TributeId,
  signal: SignalId,
  /** A sub-map of this map, or a separate map. */
  map: z.union([SubMapId, CampaignPair]),
  separateMap: CampaignPair,
  stance: Stance,
  mask: Mask,
  flag: z.boolean(),
  integer: Int32,
  /** A screen marker slot. */
  marker: z
    .number()
    .int()
    .min(0)
    .max(MISSION_GUI_MARKERS - 1),
  /** One bit of a 32-bit mask. */
  bit: z
    .number()
    .int()
    .min(0)
    .max(MASK_BITS - 1),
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
  area: 'place',
  areaOrWholeMap: 'place',
  square: 'place',
  people: 'people',
  peopleOrKeep: 'people',
  vehicles: 'vehicles',
  buildings: 'buildings',
  animals: 'animals',
  rule: 'rule',
  text: 'text',
  page: 'page',
  tribute: 'tribute',
  signal: 'signal',
  map: 'subMap',
};
/** The values a reference field holds in place of an id. */
export const NAMED_FORMS: ReadonlySet<unknown> = new Set(['untagged', 'keep', 'wholeMap']);
/** The line values that hold a seat. */
export const SEAT_VALUES: ReadonlySet<LineValue> = new Set(['seat', 'wildSeat', 'everySeat']);
/** The field value of a time condition. */
const TIME: LineValue = 'seconds';

/** A stored field: its name and what it holds. */
interface FieldSpec {
  readonly field: string;
  readonly value: LineValue;
}

/** The parameter kinds that only ever come as a pair, so they have no field of their own. */
type PairedKind = 'campaignId' | 'mapId';

/** Each parameter kind's field, where neither a pair nor an override of the opcode applies. */
const KIND_FIELDS = {
  player: { field: 'player', value: 'seat' },
  otherPlayer: { field: 'otherPlayer', value: 'seat' },
  tribeName: { field: 'tribe', value: 'tribe' },
  jobName: { field: 'job', value: 'job' },
  vehicleTypeName: { field: 'vehicleType', value: 'vehicleType' },
  goodName: { field: 'good', value: 'good' },
  houseTypeName: { field: 'houseType', value: 'houseType' },
  houseName: { field: 'house', value: 'house' },
  landscapeName: { field: 'landscape', value: 'landscape' },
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
  behaviourFlags: { field: 'behaviour', value: 'mask' },
  builtFlag: { field: 'built', value: 'flag' },
  captainFlag: { field: 'withCaptain', value: 'flag' },
  replayFlag: { field: 'replay', value: 'flag' },
  flag: { field: 'flag', value: 'flag' },
  seconds: { field: 'seconds', value: 'seconds' },
  amount: { field: 'amount', value: 'integer' },
  level: { field: 'level', value: 'integer' },
  soundId: { field: 'sound', value: 'integer' },
  index: { field: 'index', value: 'integer' },
  extra: { field: 'extra', value: 'integer' },
} as const satisfies Record<Exclude<MissionParamKind, PairedKind>, FieldSpec>;

/** Two adjacent parameters that one field stands for, in every opcode. */
const PAIR_FIELDS = {
  'point+range': { field: 'area', value: 'area' },
  'campaignId+mapId': { field: 'map', value: 'map' },
} as const satisfies Record<string, FieldSpec>;

type OpcodeTables = readonly [...typeof MISSION_GOALS, ...typeof GAME_RESULTS];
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
const WILD_PLAYER = { field: 'player', value: 'wildSeat' } as const;
const EVERY_PLAYER = { field: 'player', value: 'everySeat' } as const;
const INFO_LINE = { field: 'line', value: 'infoLine' } as const;
/** The formatter's second argument after the live count, printed where the text has a second `%d`. */
const SECOND = { field: 'second', value: 'integer' } as const;
const BEHAVIOUR = { field: 'behaviour', value: 'mask' } as const;
/** A `vertexcolors` palette index. */
const TINT = { field: 'tint', value: 'integer' } as const;
/** The reward categories a chest draws from: a mask of categories, stored as a signed number. */
const CHEST_KINDS = { field: 'chestKinds', value: 'integer' } as const;
const STEP = { field: 'step', value: 'integer' } as const;
const SEPARATE_MAP = { field: 'map', value: 'separateMap' } as const;

/**
 * Opcodes that use a generic parameter kind for something else, and so store it renamed, retyped or
 * merged; goals first, each table in its order. An override names an opcode and a parameter of its
 * row, or the compiler refuses it.
 */
const LINE_OVERRIDES = {
  BuildHumans: { humanId: { field: 'people', value: 'peopleOrKeep' } },
  AnimalsDied: { objectId: ANIMALS },
  FindAnimals: { objectId: ANIMALS },
  NumberOfAnimals: { player: WILD_PLAYER },
  NumberOfAnimalsInArea: { player: WILD_PLAYER },

  SetLandscape: { flag: { field: 'force', value: 'flag' } },
  AllowMap: { 'campaignId+mapId': SEPARATE_MAP },
  CloseMap: { 'campaignId+mapId': SEPARATE_MAP },
  ExploreArea: { 'point+range': { field: 'area', value: 'areaOrWholeMap' } },
  '1 Open/0 CloseWallGate': { flag: { field: 'open', value: 'flag' } },
  /** A film by its number. */
  'Mission quit and play video': { amount: { field: 'film', value: 'integer' } },
  SetPlayerBehaviourFlag: { amount: BEHAVIOUR },
  SetHumanBehaviourFlag: { amount: BEHAVIOUR },
  SetRandomChestOnRandomPos: { amount: CHEST_KINDS },
  SetAnimal: { player: WILD_PLAYER, objectId: ANIMALS },
  RemoveAnimals: { objectId: ANIMALS },
  SetGuiMarker: { objectId: { field: 'marker', value: 'marker' } },
  SetWeather: {
    'point+range': { field: 'square', value: 'square' },
    flag: { field: 'snow', value: 'flag' },
    /** The game multiplies it by 100 and clamps it to the full density. */
    amount: { field: 'density', value: 'integer' },
  },
  SetVertexColor: { amount: TINT },
  MoveUnitsInArea: { 'index+extra': { field: 'destination', value: 'point' } },
  SetHouseExtensionLevel: { amount: { field: 'level', value: 'integer' } },
  InfoClear: { player: EVERY_PLAYER, index: INFO_LINE },
  InfoShowString: { player: EVERY_PLAYER, index: INFO_LINE },
  InfoCountGoodsInArea: { player: EVERY_PLAYER, index: INFO_LINE, extra: SECOND },
  InfoCountHousesInArea: { player: EVERY_PLAYER, index: INFO_LINE, extra: SECOND },
  InfoCountHumenInArea: { player: EVERY_PLAYER, index: INFO_LINE, extra: SECOND },
  InfoCountSoldiersInArea: { player: EVERY_PLAYER, index: INFO_LINE, extra: SECOND },
  InfoCountAnimalsInArea: { player: EVERY_PLAYER, index: INFO_LINE, extra: SECOND },
  ChangeAnimalPlayerIdInArea: {
    player: WILD_PLAYER,
    otherPlayer: { field: 'otherPlayer', value: 'wildSeat' },
  },
  /** An overlay slot of the house. */
  SetHouseOverlayState: { extra: { field: 'slot', value: 'integer' } },
  SetHouseBehaviourFlag: { index: { field: 'bit', value: 'bit' } },
  SetVertexColorOnLand: { amount: TINT },
  ChangeMissionIdOfVehicles: { index: { field: 'toVehicles', value: 'vehicles' } },
  SetRandomChestOnPosition: { amount: CHEST_KINDS },
  SetMapAreaMarker: { index: STEP },
  SetMapAreaMarkerMagic: { index: STEP },
} as const satisfies Overrides;

/** One stored field of a typed line. */
export interface LineField {
  readonly name: string;
  readonly value: LineValue;
  /** The parameters it stands for, in their row's order: one, or two merged. */
  readonly params: readonly MissionParamKind[];
}

/** The overrides as the generator reads them: by opcode name, then by slot. */
type OverrideTable = {
  readonly [op: string]: { readonly [slot: string]: FieldSpec | undefined } | undefined;
};

/**
 * The stored fields of every opcode of `rows`, in parameter order. A pair the opcode's overrides or
 * {@link PAIR_FIELDS} name becomes one field; every other parameter takes its override or its kind's
 * field. Throws when two fields of one opcode share a name, or a paired kind stands alone.
 */
export function lineFields<const Rows extends readonly OpcodeRow[]>(
  rows: Rows,
  overrides: OverrideTable,
): Readonly<Record<NameOf<Rows>, readonly LineField[]>> {
  const pairs: Readonly<Record<string, FieldSpec | undefined>> = PAIR_FIELDS;
  const kinds: Readonly<Record<string, FieldSpec | undefined>> = KIND_FIELDS;
  const table: Record<string, readonly LineField[]> = {};
  for (const [op, ...params] of rows) {
    const own = overrides[op] ?? {};
    const fields: LineField[] = [];
    for (let at = 0; at < params.length; ) {
      const kind = params[at];
      const next = params[at + 1];
      if (kind === undefined) break;
      const pair = next === undefined ? undefined : `${kind}+${next}`;
      const paired = pair === undefined ? undefined : (own[pair] ?? pairs[pair]);
      const spec = paired ?? own[kind] ?? kinds[kind];
      if (spec === undefined) throw new Error(`${op}: ${kind} stands without its pair`);
      const taken = paired === undefined || next === undefined ? [kind] : [kind, next];
      if (fields.some((field) => field.name === spec.field)) {
        throw new Error(`${op}: two parameters store as ${spec.field}`);
      }
      fields.push({ name: spec.field, value: spec.value, params: taken });
      at += taken.length;
    }
    table[op] = fields;
  }
  // Every row wrote the entry of its own name.
  return table as Record<NameOf<Rows>, readonly LineField[]>;
}

/** The stored fields of every goal, by opcode name. */
export const GOAL_FIELDS = lineFields(MISSION_GOALS, LINE_OVERRIDES);
/** The stored fields of every result the game runs, ours among them, by opcode name. */
export const RESULT_FIELDS = lineFields(GAME_RESULTS, LINE_OVERRIDES);

type OverridesOf<Op> = Op extends keyof typeof LINE_OVERRIDES ? (typeof LINE_OVERRIDES)[Op] : object;
type KindSpec<Own, K extends MissionParamKind> = K extends keyof Own
  ? Own[K]
  : K extends keyof typeof KIND_FIELDS
    ? (typeof KIND_FIELDS)[K]
    : never;

/** The field specs of parameters `P` under overrides `Own`, as {@link lineFields} builds them. */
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

type Stored<Spec> = Spec extends FieldSpec ? z.output<(typeof LINE_VALUES)[Spec['value']]> : never;
type FieldValues<S extends readonly unknown[]> = {
  readonly [Spec in S[number] as Spec extends FieldSpec ? Spec['field'] : never]: Stored<Spec> | null;
};
type Flat<T> = { [K in keyof T]: T[K] };

/** The typed lines of one table: an `op`-tagged union of every opcode's fields, each null while unfilled. */
type TypedLines<R extends readonly OpcodeRow[]> = {
  [N in NameOf<R>]: Flat<{ readonly op: N } & FieldValues<Specs<OverridesOf<N>, ParamsOf<RowOf<R, N>>>>>;
}[NameOf<R>];
export type TypedGoal = TypedLines<typeof MISSION_GOALS>;
export type TypedResult = TypedLines<typeof GAME_RESULTS>;

/** A script line outside the goal and result grammar, kept verbatim. */
export const UnparsedLine = z.strictObject({ key: z.string(), values: z.array(z.string()) });

/**
 * Where a row kept as a line stands in the list its section makes, where the game reads that list's
 * order: `at` typed rows of the list stand before it. Absent, the line stands after them all.
 */
export const keptPosition = { at: Count.optional() };
/** A line of a list whose order the game reads, kept with its place in it. */
export const PlacedLine = UnparsedLine.extend(keptPosition);

/** A line kept as written: its tokens, the opcode name first. The game decodes it as it does today. */
export const RawLine = z.strictObject({ op: z.literal('raw'), tokens: z.array(z.string()).min(1) });
export type RawLine = z.infer<typeof RawLine>;

function lineSchema(fields: Readonly<Record<string, readonly LineField[]>>) {
  const typed = Object.entries(fields).map(([op, list]) =>
    z.strictObject({
      op: z.literal(op),
      ...Object.fromEntries(list.map((field) => [field.name, LINE_VALUES[field.value].nullable()])),
    }),
  );
  return z.discriminatedUnion('op', [RawLine, ...typed]);
}

export type GoalLine = TypedGoal | RawLine;
export type ResultLine = TypedResult | RawLine;
// The tables drive the shapes, so each built schema is asserted into the union its table describes.
/** A condition of a rule. */
export const GoalLine = lineSchema(GOAL_FIELDS) as unknown as z.ZodType<GoalLine, GoalLine>;
/** An action of a rule. */
export const ResultLine = lineSchema(RESULT_FIELDS) as unknown as z.ZodType<ResultLine, ResultLine>;

/** Whether a typed condition among `conditions` holds a time. */
export function holdsTime(conditions: readonly GoalLine[]): boolean {
  return conditions.some(
    (line) => line.op !== 'raw' && GOAL_FIELDS[line.op].some((field) => field.value === TIME),
  );
}

/** What a typed line holds in the field named `name`: its value, or null while unfilled. */
export function storedIn(line: GoalLine | ResultLine, name: string): unknown {
  const stored: Readonly<Record<string, unknown>> = line;
  return stored[name];
}
