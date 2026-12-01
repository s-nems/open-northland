import { z } from 'zod';
import { MISSION_TRIBUTE_SLOTS } from '../missions/slots.js';
import {
  PLACED_SCALE_FULL_PCT,
  PlacedConditionPct,
  PlacedHitpoints,
  PlacedScalePct,
} from '../schema/actors/body.js';
import { EQUIP_MISC_PLACES } from '../schema/actors/equipment.js';
import {
  MAP_GOAL_GOODS_MAX,
  MAP_MULTIPLAYER_GOALS_MAX,
  MAP_RELATION_FLAG_KEYS,
  MAP_WEATHER_DENSITY_FULL,
  type MapPlayerSlot,
  type MapScript,
  MapWeatherRectangle,
  PLAYER_COLOR_NAMES,
} from '../schema/maps/script.js';
import { boundedLists, MAX_LONG_LIST_ENTRIES } from './bounded.js';
import { setOf } from './canonical.js';
import { ComputerSeat, ConditionSlot } from './computer.js';
import { documentHeader } from './header.js';
import {
  AreaId,
  FolderId,
  GroupId,
  Label,
  PointId,
  RuleId,
  Seat,
  SignalId,
  SquareId,
  seatOr,
  TextId,
  TributeId,
  UnitId,
} from './ids.js';
import { GoalLine, keptPosition, ResultLine, UnparsedLine } from './lines.js';
import { Modules } from './modules.js';
import { Amount, ContentName, Count, Mask, Stance } from './values.js';

/** A placed building's place on its chain, counted from 0. */
const MAX_BUILDING_LEVEL = 255;
/** The `experience` tracks the engine owns, which no `jobExperience` slug takes: the one fight counter,
 *  and a catapult commander's aim. */
export const FIGHT_TRACK = 'fight';
export const CATAPULT_TRACK = 'catapult';
export const ENGINE_TRACKS: ReadonlySet<string> = new Set([FIGHT_TRACK, CATAPULT_TRACK]);

/** The `[playermisc]` line each field of a seat is read from and lowers to. */
export const SEAT_LINE_KEYS = {
  name: 'nametribe',
  shortName: 'nametribeshort',
  neverDies: 'playerneverdies',
} as const;
/** The `[multiplayer]` line the lobby's hidden seats lower to. */
export const LOBBY_HIDDEN_KEY = 'playerhideinmenu';
/** The `[playermisc]` line of a `noFirstSeenMessage` lock. */
export const FIRST_SEEN_KEY = 'noseenfirstmessage';
/** The `[playermisc]` line each lock of a pair is read from and lowers to. */
export const LOCK_LINE_KEYS = { ...MAP_RELATION_FLAG_KEYS, noFirstSeenMessage: FIRST_SEEN_KEY } as const;
/** How many of a rule's conditions must hold, by its `successfullif` code. */
export const RULE_REQUIREMENTS = ['all', 'any', 'half', 'none', 'never'] as const;

/** The `description` value of a rule without a goal text. */
export const NO_GOAL_TEXT = -1;

/** An optional list is left out when empty, so equal content keeps one form. */
const someOf = <Item extends z.ZodType>(item: Item) => z.array(item).min(1).optional();
const bySeat = (row: { readonly seat: number }) => row.seat;

/** A half-cell node of the lattice. */
const node = { hx: z.number().int(), hy: z.number().int() };
const RawSection = z.strictObject({
  section: z.string(),
  key: z.string(),
  values: z.array(z.string()),
  ...keptPosition,
});
/** Who plays a seat: a person, the computer, or nobody. */
const SeatControl = z.enum(['human', 'computer', 'none']);
/** The roster's player type of each seat control and lobby choice: the game calls the computer `ai`. */
export const SEAT_PLAYER_TYPES = {
  human: 'human',
  computer: 'ai',
  none: 'none',
} as const satisfies Readonly<Record<z.infer<typeof SeatControl>, MapPlayerSlot['type']>>;
const TributeSlot = z
  .number()
  .int()
  .min(0)
  .max(MISSION_TRIBUTE_SLOTS - 1);
/** A behaviour mask, absent rather than 0. */
const Behaviour = Mask.min(1).optional();

const SeatEntry = z.strictObject({
  seat: Seat,
  type: SeatControl,
  tribe: ContentName,
  colour: z.enum(PLAYER_COLOR_NAMES),
  name: TextId.optional(),
  shortName: TextId.optional(),
  neverDies: z.literal(true).optional(),
});

/** The `[multiplayer]` table: the controls the lobby offers per seat, the seats it hides, whether the
 *  authored colours are fixed. */
const Lobby = z.strictObject({
  offers: setOf(
    z.strictObject({
      seat: Seat,
      allowed: setOf(SeatControl, (control) => SeatControl.options.indexOf(control)),
    }),
    bySeat,
  ),
  hidden: setOf(Seat, (seat) => seat),
  fixedColours: z.boolean(),
  unparsed: z.array(RawSection),
});

const MatchGoal = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('goods'),
    goods: z.array(z.strictObject({ good: ContentName, amount: Amount })).max(MAP_GOAL_GOODS_MAX),
  }),
  z.strictObject({ kind: z.literal('inhabitants'), count: Amount, soldiers: z.boolean() }),
  z.strictObject({ kind: z.literal('wonByMission') }),
  z.strictObject({ kind: z.literal('lostByMission') }),
]);

/** A directed stance; a pair without one starts neutral. */
const Relation = z
  .strictObject({ from: Seat, to: Seat, stance: Stance })
  .refine((row) => row.from !== row.to, 'relates a seat to itself');

const LockKind = z.enum(['notChangeable', 'hide', 'hideDetails', 'noFirstSeenMessage']);
/** An unordered pair of seats, the lower first. */
const RelationLock = z
  .strictObject({ kind: LockKind, a: Seat, b: Seat })
  .refine((row) => row.a < row.b, 'names its seats out of order');

/** Every location a rule or a computer task names; `range` and `half` are hexes. */
const Place = z.discriminatedUnion('kind', [
  z.strictObject({ id: PointId, kind: z.literal('point'), ...node, label: Label.optional() }),
  z.strictObject({ id: AreaId, kind: z.literal('area'), ...node, range: Count, label: Label.optional() }),
  z.strictObject({ id: SquareId, kind: z.literal('square'), ...node, half: Count, label: Label.optional() }),
]);

const Trade = z.strictObject({
  give: ContentName,
  giveAmount: Amount,
  take: ContentName,
  takeAmount: Amount,
});
/** `number` is the mission object id the game uses; buildings and animals share one number space. */
const group = { number: Amount, label: Label.optional() };
const Group = z.discriminatedUnion('kind', [
  z.strictObject({
    id: GroupId,
    kind: z.literal('people'),
    ...group,
    /** The first placed person of the group carries it. */
    name: TextId.optional(),
    /** `randompalette.ini` recipes laid on every placed member. */
    palettes: someOf(ContentName),
  }),
  z.strictObject({ id: GroupId, kind: z.literal('vehicles'), ...group }),
  z.strictObject({ id: GroupId, kind: z.literal('buildings'), ...group, trades: someOf(Trade) }),
  z.strictObject({ id: GroupId, kind: z.literal('animals'), ...group }),
]);

const Stock = z.strictObject({ good: ContentName, count: Amount });

/** The slots of a placed person's equipment that hold one good each. A soldier's weapon is his job's
 *  class weapon, so no slot names it. */
export const PERSON_EQUIPMENT_SLOTS = ['armor', 'boots', 'tool'] as const;
export type PersonEquipmentSlot = (typeof PERSON_EQUIPMENT_SLOTS)[number];

/** A placed person's own body: his hit point pool and his drawn size. */
export const PERSON_BODY_FIELDS = ['hitpoints', 'scalePct'] as const;
export type PersonBodyField = (typeof PERSON_BODY_FIELDS)[number];

/** What a placed person holds from the start: a good per slot and up to the game's carried goods in
 *  `misc`, each named as goods are elsewhere. Left out when it holds nothing. */
export const PersonEquipment = z
  .strictObject({
    armor: ContentName.optional(),
    boots: ContentName.optional(),
    tool: ContentName.optional(),
    misc: z.array(ContentName).min(1).max(EQUIP_MISC_PLACES).optional(),
  })
  .refine((equipment) => Object.values(equipment).some((held) => held !== undefined), 'holds nothing');
export type PersonEquipment = z.infer<typeof PersonEquipment>;

/** Where a placed person stands and whose he is. */
const personPlace = { id: UnitId, kind: z.literal('person'), ...node, seat: Seat };
/** What a placed person holds beside his people and trade. */
const personDetails = {
  group: GroupId.optional(),
  behaviour: Behaviour,
  gathers: ContentName.optional(),
  /** The building unit he lives in. */
  home: UnitId.optional(),
  /** The building unit he works at or is posted to. */
  work: UnitId.optional(),
  crews: z.strictObject({ vehicle: UnitId, inside: z.boolean() }).optional(),
  /** `track` is a `jobExperience` slug or one of {@link ENGINE_TRACKS}. A track without experience has no
   *  row. */
  experience: someOf(z.strictObject({ track: ContentName, amount: Amount })),
  equipment: PersonEquipment.optional(),
  /** His own hit point pool in place of his people's, which he also heals up to; a grown person's
   *  only. Absent keeps his people's. */
  hitpoints: PlacedHitpoints.optional(),
  /** How large he draws, in percent of his look's size, about his feet; a grown person's only.
   *  Absent rather than full size. */
  scalePct: PlacedScalePct.refine((pct) => pct !== PLACED_SCALE_FULL_PCT, 'full size is absent').optional(),
};
/** A placed person of a people and a trade, or a man of no people (`noPeople`), whom the game places
 *  idle and draws nowhere. Original behavior: a `sethuman` whose names no table holds reads as tribe 0
 *  and job 0, and such a man still counts as an adult man of his seat. */
const Person = z.discriminatedUnion('noPeople', [
  z.strictObject({
    ...personPlace,
    noPeople: z.undefined().optional(),
    tribe: ContentName,
    job: ContentName,
    ...personDetails,
  }),
  z.strictObject({
    ...personPlace,
    noPeople: z.literal(true),
    tribe: z.undefined().optional(),
    job: z.undefined().optional(),
    ...personDetails,
  }),
]);

/** A placed building, person, animal, vehicle or signpost, in placement order. */
export const Unit = z.discriminatedUnion('kind', [
  z.strictObject({
    id: UnitId,
    kind: z.literal('building'),
    ...node,
    seat: Seat,
    house: ContentName,
    level: z.number().int().min(0).max(MAX_BUILDING_LEVEL),
    group: GroupId.optional(),
    stock: someOf(Stock),
    /** The share of its hit points it starts with, in percent; absent for full. */
    conditionPct: PlacedConditionPct.optional(),
  }),
  Person,
  z.strictObject({
    id: UnitId,
    kind: z.literal('animal'),
    ...node,
    seat: seatOr('wild'),
    /** An animal tribe, with or without a living record. */
    species: ContentName,
    group: GroupId.optional(),
    behaviour: Behaviour,
  }),
  z.strictObject({
    id: UnitId,
    kind: z.literal('vehicle'),
    ...node,
    seat: Seat,
    tribe: ContentName,
    vehicle: ContentName,
    group: GroupId.optional(),
    stock: someOf(Stock),
  }),
  z.strictObject({ id: UnitId, kind: z.literal('signpost'), ...node, seat: Seat }),
]);

/** What a permission row names: a job, a house type or a good, each by its slug. */
export const PERMISSION_KINDS = ['job', 'houseType', 'good'] as const;
export type PermissionKind = (typeof PERMISSION_KINDS)[number];
type MapPermissionKind = NonNullable<MapScript['permissions']>[number]['kind'];
/** The `[allowedthings]` row kind each permission kind lowers to. */
export const PERMISSION_ROW_KINDS = {
  job: 'job',
  houseType: 'house',
  good: 'good',
} as const satisfies Readonly<Record<PermissionKind, MapPermissionKind>>;

const Family = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('marry'), woman: UnitId, man: UnitId }),
  z.strictObject({ kind: z.literal('childOf'), child: UnitId, woman: UnitId }),
]);

/** The kinds of starting paper, each with the `SPECIAL_ITEM_TYPE_*` code it lowers to. */
export const PAPER_KIND_CODES = {
  indulgence: 1,
  placeAny: 2,
  placeHouse: 3,
  placeStockedHouse: 4,
  buildPermit: 5,
  learnPermit: 6,
  producePermit: 7,
} as const;
export type PaperKind = keyof typeof PAPER_KIND_CODES;
/** A paper of a kind that names nothing, a house type, a job or a good. */
const paper = <Kind extends PaperKind>(kind: Kind) => ({ seat: Seat, kind: z.literal(kind) });
export const Paper = z.discriminatedUnion('kind', [
  z.strictObject(paper('indulgence')),
  z.strictObject(paper('placeAny')),
  z.strictObject({ ...paper('placeHouse'), house: ContentName }),
  z.strictObject({ ...paper('placeStockedHouse'), house: ContentName }),
  z.strictObject({ ...paper('buildPermit'), house: ContentName }),
  z.strictObject({ ...paper('learnPermit'), job: ContentName }),
  z.strictObject({ ...paper('producePermit'), good: ContentName }),
]);
export type Paper = z.infer<typeof Paper>;

const Start = z.strictObject({
  /** `[specialItems]`. */
  papers: z.array(Paper),
  /** `[allowedthings]`: `name` is a job, house type or good. */
  permissions: z
    .array(
      z.strictObject({
        seat: Seat,
        tribe: ContentName,
        kind: z.enum(PERMISSION_KINDS),
        name: ContentName,
        allowed: z.boolean(),
      }),
    )
    .max(MAX_LONG_LIST_ENTRIES),
  weather: z.array(
    z.strictObject({
      weather: MapWeatherRectangle.shape.weather,
      min: z.strictObject(node),
      max: z.strictObject(node),
      density: z.number().int().min(0).max(MAP_WEATHER_DENSITY_FULL),
    }),
  ),
});

const Rule = z.strictObject({
  id: RuleId,
  /** `debuginfo`. */
  label: Label.optional(),
  /** On at the start. */
  active: z.boolean(),
  /** Listed among the mission's goals. */
  visible: z.boolean(),
  /** `description`; absent lists nothing. */
  goalText: TextId.optional(),
  /** How many conditions must hold; `never` is a rule that fires for none, which others may still probe. */
  require: z.enum(RULE_REQUIREMENTS),
  conditions: z.array(GoalLine),
  actions: z.array(ResultLine),
  /** The rule switches itself on again as its last action, which the world build appends. */
  repeat: z.literal(true).optional(),
  /** The world build lowers the rule to one that does nothing, so no index moves. */
  skip: z.literal(true).optional(),
  unparsed: someOf(UnparsedLine),
});

const Folder = z.strictObject({
  id: FolderId,
  label: Label.optional(),
  rules: z.array(Rule).max(MAX_LONG_LIST_ENTRIES),
});

/**
 * Who plays, where everything starts, and the rules: a map's or a sub-map's script. Lists that are
 * sets parse sorted, seats by seat; every other list keeps its order. {@link ScriptDocument} bounds its
 * lists.
 */
export const ScriptShape = z.strictObject({
  header: documentHeader('script'),
  seats: setOf(SeatEntry, bySeat),
  /** Its presence makes a multiplayer map. */
  lobby: Lobby.optional(),
  /** `[misc_multiplayer_goals]`. */
  goals: z.array(MatchGoal).min(1).max(MAP_MULTIPLAYER_GOALS_MAX).optional(),
  relations: setOf(
    Relation,
    (row) => row.from,
    (row) => row.to,
  ),
  relationLocks: setOf(
    RelationLock,
    (row) => LockKind.options.indexOf(row.kind),
    (row) => row.a,
    (row) => row.b,
  ),
  places: z.array(Place).max(MAX_LONG_LIST_ENTRIES),
  groups: z.array(Group).max(MAX_LONG_LIST_ENTRIES),
  /** A signal raises every seat's `onExternal` conditions that name it, at its slot. */
  signals: z.array(z.strictObject({ id: SignalId, slot: ConditionSlot, label: Label.optional() })),
  tributes: z.array(z.strictObject({ id: TributeId, slot: TributeSlot, label: Label.optional() })),
  units: z.array(Unit).max(MAX_LONG_LIST_ENTRIES),
  families: z.array(Family).max(MAX_LONG_LIST_ENTRIES),
  start: Start,
  /** Rules in run order: the folders' rules one after another. */
  folders: z.array(Folder).min(1),
  computer: setOf(ComputerSeat, bySeat),
  modules: Modules,
  /** Lines no reader decodes, kept verbatim. */
  unparsed: z.array(RawSection),
});
export const ScriptDocument = boundedLists(ScriptShape);
export type ScriptDocument = z.infer<typeof ScriptDocument>;
export type Folder = z.infer<typeof Folder>;
export type Rule = z.infer<typeof Rule>;
export type Place = z.infer<typeof Place>;
export type Group = z.infer<typeof Group>;
export type Unit = z.infer<typeof Unit>;
export type Person = Extract<Unit, { readonly kind: 'person' }>;
export type Family = z.infer<typeof Family>;
export type RawSection = z.infer<typeof RawSection>;
