import {
  Amount,
  AssetId,
  BUTTON_ICONS,
  ContentName,
  Count,
  FIGHT_EXPERIENCE_FULL,
  Int32,
  MAP_GOAL_GOODS_MAX,
  MAP_MULTIPLAYER_GOALS_MAX,
  MAP_WEATHER_DENSITY_FULL,
  type MapPlayerSlot,
  MapPoint,
  type MapRelationFlag,
  type MapScript,
  MapWeatherRectangle,
  MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
  MISSION_BUTTON_MAX_COST_GOODS,
  MISSION_BUTTONS,
  MISSION_QUESTION_MAX_ANSWERS,
  MISSION_QUESTION_MIN_ANSWERS,
  MISSION_QUESTIONS,
  OPTION_CHOICES,
  PLACED_SCALE_FULL_PCT,
  PLAYER_COLOR_NAMES,
  PlacedConditionPct,
  PlacedHitpoints,
  PlacedScalePct,
  Seat,
  Stance,
} from '@open-northland/data';
import { z } from 'zod';
import { boundedLists, MAX_LONG_LIST_ENTRIES } from '../bounded.js';
import { setOf, someSetOf } from '../canonical.js';
import { documentHeader } from '../header.js';
import {
  AnimalGroupId,
  AreaId,
  BuildingGroupId,
  ButtonId,
  CounterId,
  CounterRef,
  FolderId,
  GroupId,
  Label,
  PeopleGroupId,
  PointId,
  QuestionId,
  RouteId,
  RuleId,
  SharedCounterId,
  SignalId,
  SquareId,
  seatOr,
  TextId,
  TributeId,
  UnitId,
  VehicleGroupId,
} from '../ids.js';
import { buildingIdentity } from './building.js';
import { ComputerSeat } from './computer.js';
import {
  HERO_HAS_PEOPLE,
  HERO_NAMED,
  heroHasPeople,
  heroIsNamed,
  identityFields,
  ONLY_CIVILIAN_GROWS,
  ONLY_SOLDIER_ARMED,
  onlyCivilianGrows,
  onlySoldierIsArmed,
  PersonKit,
} from './identity.js';
import { ActionLine, ConditionLine } from './lines.js';
import { ANIMAL_TRAITS, maskNameList, PERSON_TRAITS } from './masks.js';
import { RuleSeat } from './seats.js';

/** The `experience` tracks the engine owns, which no `jobExperience` slug takes: the one fight counter,
 *  and a catapult commander's aim. */
export const FIGHT_TRACK = 'fight';
export const CATAPULT_TRACK = 'catapult';
export const ENGINE_TRACKS: ReadonlySet<string> = new Set([FIGHT_TRACK, CATAPULT_TRACK]);
const FIGHT_PAST_FULL = `holds more fight experience than full (${FIGHT_EXPERIENCE_FULL})`;

/** The `[playermisc]` line each field of a seat is read from and lowers to. */
export const SEAT_LINE_KEYS = {
  name: 'nametribe',
  shortName: 'nametribeshort',
  neverDies: 'playerneverdies',
} as const;
/** The `[multiplayer]` line the lobby's hidden seats lower to. */
export const LOBBY_HIDDEN_KEY = 'playerhideinmenu';
/** How many of a rule's conditions must hold, by its `successfullif` code. */
export const RULE_REQUIREMENTS = ['all', 'any', 'half', 'none'] as const;

/** The `description` value of a rule without an objective. */
export const NO_OBJECTIVE = -1;

/** An optional list is left out when empty, so equal content keeps one form. */
const someOf = <Item extends z.ZodType>(item: Item) => z.array(item).min(1).optional();
/** A flag: written only as `true`, and absent for false. */
const flag = z.literal(true).optional();
const bySeat = (row: { readonly seat: number }) => row.seat;

/** A half-cell node as the game reads it, on the lattice or off it. */
const node = { hx: Int32, hy: Int32 };
/** Each seat has one of the thing: a rule for each seat reads and writes its own seat's. */
const perSeat = flag;
/** A half-cell node a unit stands on, which lies on the map. */
const mapNode = { hx: MapPoint, hy: MapPoint };
/** Who plays a seat: a person, the computer, or nobody. */
const SeatControl = z.enum(['human', 'computer', 'none']);
/** The roster's player type of each seat control and lobby choice: the game calls the computer `ai`. */
export const SEAT_PLAYER_TYPES = {
  human: 'human',
  computer: 'ai',
  none: 'none',
} as const satisfies Readonly<Record<z.infer<typeof SeatControl>, MapPlayerSlot['type']>>;
/** A person's and an animal's behavior: the traits it has, absent rather than none. */
const PersonBehavior = maskNameList(PERSON_TRAITS, 1).optional();
const AnimalBehavior = maskNameList(ANIMAL_TRAITS, 1).optional();
/** So much of a good. */
const Goods = z.strictObject({ good: ContentName, amount: Amount });

const SeatEntry = z.strictObject({
  seat: Seat,
  control: SeatControl,
  tribe: ContentName,
  color: z.enum(PLAYER_COLOR_NAMES),
  name: TextId.optional(),
  shortName: TextId.optional(),
  neverDies: flag,
});

/** The `[multiplayer]` table: the controls the lobby offers per seat, whether a seat nobody takes may
 *  stand idle, the seats it hides, whether the authored colors are fixed. */
const Lobby = z.strictObject({
  offers: setOf(
    z.strictObject({
      seat: Seat,
      allowed: setOf(SeatControl, (control) => SeatControl.options.indexOf(control)),
      noIdle: flag,
    }),
    bySeat,
  ),
  hidden: someSetOf(Seat, (seat) => seat),
  fixedColors: flag,
});

/** One row of the victory table; `soldiers` counts only soldiers. */
const VictoryRow = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('goods'), goods: z.array(Goods).min(1).max(MAP_GOAL_GOODS_MAX) }),
  z.strictObject({ kind: z.literal('inhabitants'), count: Amount, soldiers: flag }),
  z.strictObject({ kind: z.literal('wonByRule') }),
  z.strictObject({ kind: z.literal('lostByRule') }),
]);
/** The `[misc_multiplayer_goals]` row kind each victory row lowers to. */
export const VICTORY_ROW_KINDS = {
  goods: 'goods',
  inhabitants: 'inhabitants',
  wonByRule: 'wonByMission',
  lostByRule: 'lostByMission',
} as const satisfies Readonly<
  Record<z.infer<typeof VictoryRow>['kind'], NonNullable<MapScript['multiplayerGoals']>[number]['kind']>
>;

/** A directed stance; a pair without one starts neutral. */
const Relation = z
  .strictObject({ from: Seat, to: Seat, stance: Stance })
  .refine((row) => row.from !== row.to, 'relates a seat to itself');

const RelationFlagKind = z.enum(['locked', 'hidden', 'detailsHidden']);
/** A flag of an unordered pair of seats, the lower first. */
const RelationFlag = z
  .strictObject({ kind: RelationFlagKind, a: Seat, b: Seat })
  .refine((row) => row.a < row.b, 'names its seats out of order');
/** The relation flag row each flag lowers to. */
export const RELATION_FLAG_ROW_KINDS = {
  locked: 'notChangeable',
  hidden: 'hide',
  detailsHidden: 'hideDetails',
} as const satisfies Readonly<Record<z.infer<typeof RelationFlagKind>, MapRelationFlag['kind']>>;

/** Where the place of one seat stands, in a place each seat has one of. */
const SeatNode = z.strictObject({ seat: Seat, ...node });
/** What a point or an area each seat has one of holds: a seat without a node of its own has its
 *  on the place's node. */
const seatPlace = { perSeat, seatNodes: someSetOf(SeatNode, bySeat) };
const SEAT_NODES_ALONE = 'holds a node for a seat, which only a place each seat has one of does';
const nodesAreSeats = (place: { readonly perSeat?: true | undefined; readonly seatNodes?: unknown }) =>
  place.seatNodes === undefined || place.perSeat === true;
/** The fewest and the most nodes a route leads through. */
export const ROUTE_NODES_MIN = 2;
export const ROUTE_NODES_MAX = 64;
/** Every location a rule or a computer task names; `range` is hexes, a square's to each side. A place
 *  that follows a group stands where the group stands, whatever its own node. A route leads through
 *  its `nodes` in order. */
const Place = z.discriminatedUnion('kind', [
  z
    .strictObject({
      id: PointId,
      kind: z.literal('point'),
      ...node,
      follows: GroupId.optional(),
      label: Label.optional(),
      ...seatPlace,
    })
    .refine(nodesAreSeats, SEAT_NODES_ALONE),
  z
    .strictObject({
      id: AreaId,
      kind: z.literal('area'),
      ...node,
      range: Count,
      follows: GroupId.optional(),
      label: Label.optional(),
      ...seatPlace,
    })
    .refine(nodesAreSeats, SEAT_NODES_ALONE),
  z.strictObject({ id: SquareId, kind: z.literal('square'), ...node, range: Count, label: Label.optional() }),
  z.strictObject({
    id: RouteId,
    kind: z.literal('route'),
    nodes: z.array(z.strictObject(node)).min(ROUTE_NODES_MIN).max(ROUTE_NODES_MAX),
    label: Label.optional(),
  }),
]);

const Trade = z.strictObject({ give: Goods, take: Goods });
/** A group's id carries the mission object id the game uses, with a prefix per kind: each kind numbers
 *  apart. */
const Group = z.discriminatedUnion('kind', [
  z.strictObject({
    id: PeopleGroupId,
    kind: z.literal('people'),
    label: Label.optional(),
    /** The first placed person of the group carries it. */
    name: TextId.optional(),
    /** `randompalette.ini` recipes laid on every member, placed or put in it by a `spawnPeople` line or task. */
    palettes: someOf(ContentName),
    perSeat,
  }),
  z.strictObject({ id: VehicleGroupId, kind: z.literal('vehicles'), label: Label.optional(), perSeat }),
  z.strictObject({
    id: BuildingGroupId,
    kind: z.literal('buildings'),
    label: Label.optional(),
    trades: someOf(Trade),
    perSeat,
  }),
  z.strictObject({ id: AnimalGroupId, kind: z.literal('animals'), label: Label.optional(), perSeat }),
]);
/** The prefix of a group's id by its kind. */
export const GROUP_ID_PREFIXES = {
  people: 'gp',
  vehicles: 'gv',
  buildings: 'gb',
  animals: 'ga',
} as const satisfies Readonly<Record<Group['kind'], string>>;

/** The id of the group of `kind` the game numbers `number`. */
export function groupIdOf(kind: Group['kind'], number: number): GroupId {
  return `${GROUP_ID_PREFIXES[kind]}${number}`;
}

/** A group of `kind` the game numbers `number`, holding nothing else. */
export function numberedGroup(kind: Group['kind'], number: number): Group {
  switch (kind) {
    case 'people':
      return { id: `${GROUP_ID_PREFIXES.people}${number}`, kind };
    case 'vehicles':
      return { id: `${GROUP_ID_PREFIXES.vehicles}${number}`, kind };
    case 'buildings':
      return { id: `${GROUP_ID_PREFIXES.buildings}${number}`, kind };
    case 'animals':
      return { id: `${GROUP_ID_PREFIXES.animals}${number}`, kind };
  }
}

/** A placed person's own body: his hit point pool and his drawn size. */
export const PERSON_BODY_FIELDS = ['hitpoints', 'scalePct'] as const;
export type PersonBodyField = (typeof PERSON_BODY_FIELDS)[number];

/** Where a placed person stands and whose he is. */
const personPlace = {
  id: UnitId,
  kind: z.literal('person'),
  label: Label.optional(),
  ...mapNode,
  seat: Seat,
};
/** What a placed person holds beside who he is. */
const personDetails = {
  group: GroupId.optional(),
  behavior: PersonBehavior,
  gathers: ContentName.optional(),
  /** The building unit he lives in. */
  home: UnitId.optional(),
  /** The building unit he works at or is posted to. */
  work: UnitId.optional(),
  /** The vehicle unit he starts at, aboard it with `inside`. */
  crews: z.strictObject({ vehicle: UnitId, inside: flag }).optional(),
  /** `track` is a `jobExperience` slug or one of {@link ENGINE_TRACKS}. A track without experience has no
   *  row. */
  experience: someOf(
    z
      .strictObject({ track: ContentName, amount: Amount })
      .refine(
        ({ track, amount }) => track !== FIGHT_TRACK || amount <= FIGHT_EXPERIENCE_FULL,
        FIGHT_PAST_FULL,
      ),
  ),
  equipment: PersonKit.optional(),
  /** His own hit point pool in place of his people's, which he also heals up to; a grown person's
   *  only. Absent keeps his people's. */
  hitpoints: PlacedHitpoints.optional(),
  /** How large he draws, in percent of his look's size, about his feet; a grown person's only.
   *  Absent rather than full size. */
  scalePct: PlacedScalePct.refine((pct) => pct !== PLACED_SCALE_FULL_PCT, 'full size is absent').optional(),
  /** His blows and shots chill what they hit. */
  frostBlows: flag,
};
/** The fields a man of no people leaves out. */
const noIdentity = {
  tribe: z.undefined().optional(),
  profession: z.undefined().optional(),
  hero: z.undefined().optional(),
  stage: z.undefined().optional(),
  sex: z.undefined().optional(),
};
/**
 * A placed person: one of a people by his identity, of `tribe` or without one of the people of his
 * seat, a soldier's weapon in his equipment; or a man of no people (`noPeople`), whom the game places
 * idle and draws nowhere. Original behavior: a `sethuman` whose names no table holds reads as tribe 0
 * and job 0, and such a man still counts as an adult man of his seat.
 */
const Person = z.discriminatedUnion('noPeople', [
  z
    .strictObject({
      ...personPlace,
      noPeople: z.undefined().optional(),
      tribe: ContentName.optional(),
      ...identityFields,
      ...personDetails,
    })
    .refine(heroIsNamed, HERO_NAMED)
    .refine(onlyCivilianGrows, ONLY_CIVILIAN_GROWS)
    .refine(
      ({ profession, equipment }) => onlySoldierIsArmed(profession, equipment?.weapon),
      ONLY_SOLDIER_ARMED,
    )
    .refine(heroHasPeople, HERO_HAS_PEOPLE),
  z
    .strictObject({ ...personPlace, noPeople: z.literal(true), ...noIdentity, ...personDetails })
    .refine(({ equipment }) => equipment?.weapon === undefined, ONLY_SOLDIER_ARMED),
]);

/** A placed building, person, monster, animal, vehicle or signpost, in placement order. */
export const Unit = z.discriminatedUnion('kind', [
  z.strictObject({
    id: UnitId,
    kind: z.literal('building'),
    label: Label.optional(),
    ...mapNode,
    seat: Seat,
    ...buildingIdentity,
    group: GroupId.optional(),
    stock: someOf(Goods),
    /** The share of its hit points it starts with, in percent; absent for full. */
    conditionPct: PlacedConditionPct.optional(),
    /** Its own pool of hit points in place of its type's, until an upgrade gives it the new tier's. */
    hitpoints: PlacedHitpoints.optional(),
    /** It never rises to a higher tier: neither its owner nor a computer seat upgrades it. */
    noUpgrade: z.literal(true).optional(),
    /** Its stock has no ceiling per good it takes; the goods it takes stay its type's. */
    noStockLimit: z.literal(true).optional(),
  }),
  Person,
  /** A monster of a species: it joins a `people` group and takes a person's behavior, and has no
   *  trade, home, family, experience or equipment. */
  z.strictObject({
    id: UnitId,
    kind: z.literal('monster'),
    label: Label.optional(),
    ...mapNode,
    seat: Seat,
    species: ContentName,
    group: GroupId.optional(),
    behavior: PersonBehavior,
    hitpoints: personDetails.hitpoints,
    scalePct: personDetails.scalePct,
    frostBlows: personDetails.frostBlows,
  }),
  z.strictObject({
    id: UnitId,
    kind: z.literal('animal'),
    label: Label.optional(),
    ...mapNode,
    seat: seatOr('wild'),
    /** An animal tribe, with or without a living record. */
    species: ContentName,
    group: GroupId.optional(),
    behavior: AnimalBehavior,
    /** It stands on its own point, alone, and leaves it only to fight or flee. */
    holdsPlace: flag,
  }),
  z.strictObject({
    id: UnitId,
    kind: z.literal('vehicle'),
    label: Label.optional(),
    ...mapNode,
    seat: Seat,
    /** The people whose vehicle it is; absent for the people of its seat. */
    tribe: ContentName.optional(),
    vehicleType: ContentName,
    group: GroupId.optional(),
    stock: someOf(Goods),
  }),
  z.strictObject({
    id: UnitId,
    kind: z.literal('signpost'),
    label: Label.optional(),
    ...mapNode,
    seat: Seat,
  }),
]);

/** What a ban names: a profession by its identity, or a house type or a good by its slug in the field
 *  of that name. */
export const BAN_KINDS = ['profession', 'houseType', 'good'] as const;
export type BanKind = (typeof BAN_KINDS)[number];
type MapPermissionKind = NonNullable<MapScript['permissions']>[number]['kind'];
/** The `[allowedthings]` row kind each ban kind lowers to. */
export const BAN_ROW_KINDS = {
  profession: 'job',
  houseType: 'house',
  good: 'good',
} as const satisfies Readonly<Record<BanKind, MapPermissionKind>>;
/** Whose ban it is: a seat while it plays `tribe`, absent for the people the map gives the seat. */
const ban = { seat: Seat, tribe: ContentName.optional() };
/** A seat may not learn the profession, build the house type or make the good while it plays the
 *  people. A ban of `soldier` bans the unarmed soldier and every weapon's class. */
export const Ban = z.discriminatedUnion('kind', [
  z
    .strictObject({ ...ban, kind: z.literal('profession'), ...identityFields })
    .refine(heroIsNamed, HERO_NAMED)
    .refine(onlyCivilianGrows, ONLY_CIVILIAN_GROWS),
  z.strictObject({ ...ban, kind: z.literal('houseType'), houseType: ContentName }),
  z.strictObject({ ...ban, kind: z.literal('good'), good: ContentName }),
]);
export type Ban = z.infer<typeof Ban>;

const Family = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('couple'), woman: UnitId, man: UnitId }),
  z.strictObject({ kind: z.literal('child'), child: UnitId, mother: UnitId }),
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
/** A paper of a kind that names nothing, a house type, a profession or a good. */
const paper = <Kind extends PaperKind>(kind: Kind) => ({ seat: Seat, kind: z.literal(kind) });
export const Paper = z.discriminatedUnion('kind', [
  z.strictObject(paper('indulgence')),
  z.strictObject(paper('placeAny')),
  z.strictObject({ ...paper('placeHouse'), houseType: ContentName }),
  z.strictObject({ ...paper('placeStockedHouse'), houseType: ContentName }),
  z.strictObject({ ...paper('buildPermit'), houseType: ContentName }),
  z
    .strictObject({ ...paper('learnPermit'), ...identityFields })
    .refine(heroIsNamed, HERO_NAMED)
    .refine(onlyCivilianGrows, ONLY_CIVILIAN_GROWS),
  z.strictObject({ ...paper('producePermit'), good: ContentName }),
]);
export type Paper = z.infer<typeof Paper>;

export const Start = z.strictObject({
  /** `[specialItems]`. */
  papers: z.array(Paper),
  /** `[allowedthings]`, its `forbid` rows. */
  bans: z.array(Ban).max(MAX_LONG_LIST_ENTRIES),
  weather: z.array(
    z.strictObject({
      kind: MapWeatherRectangle.shape.weather,
      min: z.strictObject(node),
      max: z.strictObject(node),
      /** How thick it falls, 0 to {@link MAP_WEATHER_DENSITY_FULL} for full. */
      density: z.number().int().min(0).max(MAP_WEATHER_DENSITY_FULL),
    }),
  ),
});

/** The most rules of one script, all its folders together: each one is judged every pass. */
export const MAX_SCRIPT_RULES = 8192;
/** The most conditions, and the most actions, of one rule. */
export const MAX_RULE_LINES = 512;

const Rule = z.strictObject({
  id: RuleId,
  /** `debuginfo`. */
  label: Label.optional(),
  /** The seats the rule runs for, each with a rule of its own. */
  seats: someSetOf(Seat, (seat) => seat),
  /** On at the start. */
  active: flag,
  /** Listed among the mission's objectives. */
  visible: flag,
  /** `description`: the text the rule is listed by; absent lists nothing. */
  objective: TextId.optional(),
  /** The counter whose live value the objective's first `%d` prints. */
  objectiveCounter: CounterRef.optional(),
  /** A time from the rule's activation whose time left the objective's first `%t` prints. */
  objectiveCountdown: z.strictObject({ seconds: Amount }).optional(),
  /** The one seat whose mission objectives list the rule; absent, every seat's do. */
  objectiveSeat: RuleSeat.optional(),
  /** How many conditions must hold; `none` fires when no condition holds. */
  require: z.enum(RULE_REQUIREMENTS),
  conditions: z.array(ConditionLine).max(MAX_RULE_LINES),
  actions: z.array(ActionLine).max(MAX_RULE_LINES),
  /** The rule switches itself on again as its last action, which the world build appends. */
  repeat: flag,
  /** The world build lowers the rule to one that does nothing, so no index moves. */
  skip: flag,
});

/** A counter's value the author gave a name, each value once. */
const CounterValueName = z.strictObject({ value: Int32, label: Label });
/** One value of an option, under the text the menu shows for it. */
const OptionChoice = z.strictObject({ value: Int32, title: TextId });
/** What the player picks before the game: the counter starts at the value of the choice. The menu opens
 *  at the choice of the counter's own `start`, else at the first. */
const CounterOption = z.strictObject({
  title: TextId,
  choices: z.array(OptionChoice).min(OPTION_CHOICES.min).max(OPTION_CHOICES.max),
});
const counterFields = {
  label: Label.optional(),
  start: Int32,
  /** The values the editor offers by name; a rule stores the number, and any other value stays allowed. */
  values: someOf(CounterValueName),
  /** On the main script alone. */
  option: CounterOption.optional(),
};
/** A whole number of the script's, which starts at `start` when the map loads. One each player has
 *  his own of gives the player no option: every seat's starts at `start`. */
const Counter = z
  .strictObject({ id: CounterId, ...counterFields, perSeat })
  .refine(
    (counter) => counter.perSeat !== true || counter.option === undefined,
    'gives an option, which a counter each seat has one of does not',
  );
/** A counter of the whole map: a sub-map starts with the value it holds as the sub-map is entered, and
 *  hands its value back as it ends. `start` is its value when the main map loads. */
const SharedCounter = z.strictObject({ id: SharedCounterId, ...counterFields });

/**
 * A button a rule shows a seat ("Buttons"): its caption, the longer text its hover shows, its
 * picture, whether it also stands on the main screen's shortcut row, whether a press takes it away
 * from the seat that pressed, the seconds that seat waits before its next press, and whether every
 * seat holds it shown before any rule ran, and the goods an answered press takes from the seat.
 */
const Button = z.strictObject({
  id: ButtonId,
  label: Label.optional(),
  text: TextId,
  hint: TextId.optional(),
  icon: z.enum(BUTTON_ICONS),
  pinned: flag,
  once: flag,
  cooldownSeconds: z.number().int().min(1).max(MISSION_BUTTON_MAX_COOLDOWN_SECONDS).optional(),
  shownAtStart: flag,
  cost: z
    .array(Goods)
    .min(1)
    .max(MISSION_BUTTON_MAX_COST_GOODS)
    .refine(
      (cost) => new Set(cost.map((each) => each.good)).size === cost.length,
      'names a good of its cost twice',
    )
    .optional(),
});

/** One answer a question offers: its words and, where it has one, a picture of the buttons'. */
const QuestionAnswer = z.strictObject({
  text: TextId,
  icon: z.enum(BUTTON_ICONS).optional(),
});
/**
 * A question a rule asks a seat ("Questions"): its heading, the longer text under it, the picture
 * beside them, the answers the seat picks one of, and the answer, counted from 1, a computer seat picks.
 */
const Question = z
  .strictObject({
    id: QuestionId,
    label: Label.optional(),
    title: TextId,
    text: TextId.optional(),
    picture: AssetId.optional(),
    answers: z.array(QuestionAnswer).min(MISSION_QUESTION_MIN_ANSWERS).max(MISSION_QUESTION_MAX_ANSWERS),
    computerAnswer: z.number().int().min(1).max(MISSION_QUESTION_MAX_ANSWERS).optional(),
  })
  .refine(
    (question) => question.computerAnswer === undefined || question.computerAnswer <= question.answers.length,
    'names an answer for a computer seat that it does not offer',
  );

const Folder = z.strictObject({
  id: FolderId,
  label: Label.optional(),
  rules: z.array(Rule).max(MAX_SCRIPT_RULES),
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
  /** `[misc_multiplayer_goals]`: how a seat of a multiplayer map wins or loses. */
  victory: z.array(VictoryRow).max(MAP_MULTIPLAYER_GOALS_MAX),
  relations: setOf(
    Relation,
    (row) => row.from,
    (row) => row.to,
  ),
  relationFlags: setOf(
    RelationFlag,
    (row) => RelationFlagKind.options.indexOf(row.kind),
    (row) => row.a,
    (row) => row.b,
  ),
  start: Start,
  places: z.array(Place).max(MAX_LONG_LIST_ENTRIES),
  groups: z.array(Group).max(MAX_LONG_LIST_ENTRIES),
  /** A signal raises every seat's `signalRaised` conditions that name it. */
  signals: z.array(z.strictObject({ id: SignalId, label: Label.optional() })),
  tributes: z.array(z.strictObject({ id: TributeId, label: Label.optional(), perSeat })),
  /** Whole numbers the rules set, add to, compare and show; absent for none. */
  counters: someOf(Counter),
  /** The counters every sub-map's rules read and write too; on the main script alone. */
  sharedCounters: someOf(SharedCounter),
  /** The buttons a rule shows a seat and waits for a press of; absent for none. */
  buttons: z.array(Button).min(1).max(MISSION_BUTTONS).optional(),
  /** The questions a rule asks a seat and waits for an answer to; absent for none. */
  questions: z.array(Question).min(1).max(MISSION_QUESTIONS).optional(),
  /** Rules in run order: the folders' rules one after another. */
  folders: z.array(Folder).min(1),
  computer: setOf(ComputerSeat, bySeat),
  units: z.array(Unit).max(MAX_LONG_LIST_ENTRIES),
  families: z.array(Family).max(MAX_LONG_LIST_ENTRIES),
});
export const ScriptDocument = boundedLists(ScriptShape);
export type ScriptDocument = z.infer<typeof ScriptDocument>;
export type Folder = z.infer<typeof Folder>;
export type Button = z.infer<typeof Button>;
export type Question = z.infer<typeof Question>;
export type QuestionAnswer = z.infer<typeof QuestionAnswer>;
export type Counter = z.infer<typeof Counter>;
export type CounterOption = z.infer<typeof CounterOption>;
export type CounterValueName = z.infer<typeof CounterValueName>;
export type SharedCounter = z.infer<typeof SharedCounter>;
export type Rule = z.infer<typeof Rule>;
export type ObjectiveCountdown = NonNullable<Rule['objectiveCountdown']>;
export type Place = z.infer<typeof Place>;
export type Route = Extract<Place, { readonly kind: 'route' }>;
/** A place that stands on one node: every kind but a route. */
export type NodePlace = Exclude<Place, Route>;
export type Group = z.infer<typeof Group>;
export type Unit = z.infer<typeof Unit>;
export type Person = Extract<Unit, { readonly kind: 'person' }>;
export type Monster = Extract<Unit, { readonly kind: 'monster' }>;
export type Family = z.infer<typeof Family>;
export type VictoryRow = z.infer<typeof VictoryRow>;

/** The people the roster gives a seat; undefined for a seat it does not list. */
export type SeatTribe = (seat: number) => string | undefined;

/** The people of each seat of `script`, which a person, a vehicle or a ban that names none is of. */
export function seatTribes(script: Pick<ScriptDocument, 'seats'>): SeatTribe {
  const tribes = new Map<number, string>();
  for (const { seat, tribe } of script.seats) if (!tribes.has(seat)) tribes.set(seat, tribe);
  return (seat) => tribes.get(seat);
}

/** How many rules the game runs of `script`, all its folders together, as `MAX_SCRIPT_RULES` counts
 *  them: a rule for each seat is one for every player of its. */
export const scriptRuleCount = (script: Pick<ScriptDocument, 'folders'>): number =>
  script.folders.reduce(
    (sum, folder) => folder.rules.reduce((held, rule) => held + (rule.seats?.length ?? 1), sum),
    0,
  );
