import {
  type AnimalAge,
  MISSION_REMOVED_VEHICLES,
  MISSION_TELEPORT_HUMANS,
  MISSION_TELEPORT_VEHICLES,
  OWN_GOAL_NAMES,
  OWN_RESULT_NAMES,
  ROUTE_ENDS,
  type RouteEnd,
} from '@open-northland/data';
import {
  type ActionLine,
  type BuildingTrait,
  COUNTED_ENEMIES,
  COUNTED_OWN,
  type ConditionLine,
  GOAL_KINDS,
  type Group,
  HALF_TIME_MIN_SECONDS,
  ignoredFields,
  LINE_CHOICES,
  type MarkerStyle,
  type PERSON_TRAITS,
  RESULT_KINDS,
  SHARE_WHOLE_PCT,
  storedIn,
  untaggedKind,
} from '@open-northland/map-format';
import { isRouteId } from './script/routes.js';
import type { SentenceNames } from './sentences/values.js';

// Editor design values: the categories, the common lists (basis: corpus use), the
// script words search matches and the trait presets (basis: corpus masks) are the editor's choices.

/** The picker's groups, in the order its shelves show them. */
export const RULE_CATEGORIES = [
  'flow',
  'ending',
  'players',
  'people',
  'places',
  'vehicles',
  'buildings',
  'goods',
  'map',
  'messages',
] as const;
export type RuleCategory = (typeof RULE_CATEGORIES)[number];

export type ConditionKind = ConditionLine['kind'];
export type ActionKind = ActionLine['kind'];
type GoalOf<Op extends ConditionKind> = Extract<ConditionLine, { readonly kind: Op }>;
type ResultOf<Op extends ActionKind> = Extract<ActionLine, { readonly kind: Op }>;
type FieldOf<Line> = Exclude<keyof Line, 'kind'> & string;

/** An optional part beside a seat hides while it names that seat's own tribe. */
export const SEAT_TRIBE: unique symbol = Symbol('seat tribe');
/** The behavior a spawned person or animal has at rest: no trait. */
const NO_TRAITS: readonly never[] = [];
/** The building trait the catalogue reads a `setBuildingBehavior` line by. */
const INDESTRUCTIBLE: BuildingTrait = 'indestructible';
/** The value at which an optional part hides. */
export type Neutral = string | number | typeof SEAT_TRIBE | typeof NO_TRAITS;

/** A number a template names that no field holds: a time worked out from field `field`, a count of
 *  the game's, or a count the line implies, shown as a slot the author changes into a counted line. */
export type Figure =
  | { readonly kind: 'time'; readonly field: string; readonly seconds: number | null }
  | { readonly kind: 'count'; readonly count: number }
  | { readonly kind: 'implied'; readonly count: number };

/** The readings a template comes in, and the one that reads a line, which may hang on the kind of a
 *  group the line names. */
interface Readings<Line, Names extends readonly string[] = readonly string[]> {
  readonly names: Names;
  pick(line: Line, names: SentenceNames): Names[number];
}

/** Readings whose `pick` can only answer one of `names`. */
function reads<Line, const Names extends readonly string[]>(
  names: Names,
  pick: (line: Line, names: SentenceNames) => Names[number],
): Readings<Line, Names> {
  return { names, pick };
}

interface Row<Line> {
  readonly category: RuleCategory;
  /** Script words a veteran searches by, beside the original name. */
  readonly aliases?: readonly string[];
  /** The field or count figure whose number picks the template's plural form. */
  readonly counted?: string;
  /** Fields the sentence shows only while they hold another value than their neutral one. */
  readonly optional?: { readonly [F in FieldOf<Line>]?: Neutral };
  readonly readings?: Readings<Line>;
  readonly figures?: { readonly [name: string]: (line: Line) => Figure };
  /** Fields shown counted from one, as the game names them. */
  readonly fromOne?: readonly FieldOf<Line>[];
  /** What a new line's fields hold beside its optional ones at rest, so it reads as written. */
  readonly starts?: { readonly [F in FieldOf<Line>]?: Line[F] };
  /** The line's seat is a computer player it addresses, which a new line never takes from the one
   *  seat a person plays. */
  readonly computerSeat?: true;
}

const ON_OFF = ['on', 'off'] as const;

/** On or off by a boolean field; an unfilled one reads on. */
function byFlag<const Field extends string>(field: Field) {
  return reads(ON_OFF, (line: { readonly [F in Field]: boolean | null }) =>
    line[field] === false ? 'off' : 'on',
  );
}

/** A seat field that may hold one named form of script player 20. */
function bySeat<const Field extends string, const Form extends string>(field: Field, form: Form) {
  return reads(['seat', form] as const, (line: { readonly [F in Field]: number | string | null }) =>
    line[field] === form ? form : 'seat',
  );
}

type GroupKind = Group['kind'];

/** The kind of the group `value` names among `kinds`: an untagged group is of its kind, and a group
 *  unfilled, gone or of a kind the line does not take reads as the first kind. */
function groupKindIn<const Kinds extends readonly [GroupKind, ...GroupKind[]]>(
  kinds: Kinds,
  value: string | null,
  names: SentenceNames,
): Kinds[number] {
  const kind = untaggedKind(value) ?? (value === null ? undefined : names.group(value)?.kind);
  return kinds.find((each) => each === kind) ?? kinds[0];
}

/** One reading for each kind of group field `field` takes, in the order the field lists them. */
function byGroup<const Field extends string, const Kinds extends readonly [GroupKind, ...GroupKind[]]>(
  field: Field,
  kinds: Kinds,
) {
  return reads(kinds, (line: { readonly [F in Field]: string | null }, names) =>
    groupKindIn(kinds, line[field], names),
  );
}

const EVERY_GROUP = ['people', 'vehicles', 'buildings', 'animals'] as const;
const MOVING_GROUPS = ['people', 'vehicles'] as const;
const HEALTH_GROUPS = ['people', 'vehicles', 'buildings'] as const;
/** How a health condition reads that asks for less than its share, by the kind of its group. */
const BELOW_READINGS = {
  people: 'peopleBelow',
  vehicles: 'vehiclesBelow',
  buildings: 'buildingsBelow',
} as const;
/** How a group near another reads, by the kind of each. */
const NEAR_READINGS = {
  people: { people: 'peopleNearPeople', vehicles: 'peopleNearVehicles', buildings: 'peopleNearBuildings' },
  vehicles: {
    people: 'vehiclesNearPeople',
    vehicles: 'vehiclesNearVehicles',
    buildings: 'vehiclesNearBuildings',
  },
} as const;

const count = (value: number): Figure => ({ kind: 'count', count: value });
/** The fewest people a line gives, and what a new one gives. */
export const ONE_PERSON = 1;
/** The behavior whose line alone the game runs as the marker above people's heads. */
const MARKER_TRAIT: Trait = 'imported';

/** The group form of a line that puts what it makes or counts in no group. */
export const NO_GROUP = 'none';
/** The group form of a count that leaves what it counts in the groups it has. */
export const KEEP_GROUPS = 'keep';
/** A count reads whether what it counts joins a group or leaves the ones it has; at rest it keeps them
 *  and the sentence says nothing of groups. */
const COUNTED_GROUP = {
  optional: { into: KEEP_GROUPS },
  readings: reads(['join', 'leave'] as const, (line: { readonly into: string | null }) =>
    line.into === NO_GROUP ? 'leave' : 'join',
  ),
} as const;
/** A line that puts what it finds into a group reads whether they join one or leave theirs. */
const GROUPED = reads(['join', 'leave'] as const, (line: { readonly into: string | null }) =>
  line.into === NO_GROUP ? 'leave' : 'join',
);
/** A line's seat field. */
export const SEAT_FIELD = 'seat';
/** A line's tribe field, which beside a seat may take the seat's own tribe. */
export const TRIBE_FIELD = 'tribe';
/** A group a line gives the people it makes, and a behavior of no trait, hide at rest. */
const SPAWN_PARTS = { into: NO_GROUP, behavior: NO_TRAITS } as const;
/** Every corpus `spawnAnimal` line spawns adults. */
const ADULT_ANIMAL: AnimalAge = 'adult';
/** `placeObject` size 1 is the corpus's usual one; size 0 clears the point instead. */
const SINGLE_SIZE = 1;
const CLEARING_SIZE = 0;
/** `setWeather` density 0 clears the weather. */
const NO_DENSITY = 0;
/** A marker ring places every marker at step 1. */
const EVERY_MARKER = 1;
/** The info lines' second number is 0 on every corpus line. */
const NO_SECOND = 0;
/** A new random switch-on draws one rule. */
const ONE_RULE = 1;
/** A hit point line counts in points until its author turns it to percent. */
const IN_POINTS = 'points';
/** A behaviour line and a camera hold last for good at rest. */
const FOR_GOOD = 0;
/** A notice shows no second line at rest. */
const NO_DESCRIPTION = 'none';
/** A sound plays alike wherever the view stands until its line gives it a place. */
const EVERYWHERE = 'everywhere';

/** A line of hit points reads by its unit; an unfilled or absent one reads in points. */
const BY_UNIT = reads(
  LINE_CHOICES.hitpointUnit,
  (line: { readonly unit?: (typeof LINE_CHOICES.hitpointUnit)[number] | null }) => line.unit ?? IN_POINTS,
);
/** A line of an area or the whole map reads by which it names; an unfilled one reads as an area. */
const AREA_OR_WHOLE_MAP = reads(['area', 'wholeMap'], (line: { readonly area?: string | null }) =>
  line.area === 'wholeMap' ? 'wholeMap' : 'area',
);
/** How a line of hit points of a seat or every seat reads, by the seat and the unit. */
const SEAT_UNIT_READINGS = {
  seat: { points: 'points', percent: 'percent' },
  every: { points: 'everyPoints', percent: 'everyPercent' },
} as const;

/** How a heal reads by its unit and whether it heals past full. */
const HEAL_UNIT_READINGS = {
  full: { points: 'points', percent: 'percent' },
  beyond: { points: 'pointsBeyond', percent: 'percentBeyond' },
} as const;
const HEAL_READINGS = reads(
  [...Object.values(HEAL_UNIT_READINGS.full), ...Object.values(HEAL_UNIT_READINGS.beyond)],
  (line: ResultOf<'healPeople'>) =>
    HEAL_UNIT_READINGS[line.beyondFull === true ? 'beyond' : 'full'][line.unit ?? IN_POINTS],
);
/** How a heal of a seat or every seat reads, by the seat, the unit and whether it heals past full. */
const SEAT_HEAL_READINGS = {
  seat: HEAL_UNIT_READINGS,
  every: {
    full: { points: 'everyPoints', percent: 'everyPercent' },
    beyond: { points: 'everyPointsBeyond', percent: 'everyPercentBeyond' },
  },
} as const;
/** How a behaviour line of a seat or every seat reads, by the seat and whether it sets or clears. */
const SEAT_FLAG_READINGS = {
  seat: { on: 'on', off: 'off' },
  every: { on: 'everyOn', off: 'everyOff' },
} as const;

/** A march along a route stays at its end at rest. */
const STAYS_AT_END = 'stay';
/** How a group sent along a route reads, by its kind, the end it starts from and what it does at the
 *  other. */
const ROUTE_READINGS = {
  people: {
    fromStart: { stay: 'peopleStay', loop: 'peopleLoop', backAndForth: 'peopleBackAndForth' },
    fromEnd: {
      stay: 'peopleStayFromEnd',
      loop: 'peopleLoopFromEnd',
      backAndForth: 'peopleBackAndForthFromEnd',
    },
  },
  vehicles: {
    fromStart: { stay: 'vehiclesStay', loop: 'vehiclesLoop', backAndForth: 'vehiclesBackAndForth' },
    fromEnd: {
      stay: 'vehiclesStayFromEnd',
      loop: 'vehiclesLoopFromEnd',
      backAndForth: 'vehiclesBackAndForthFromEnd',
    },
  },
} as const satisfies Readonly<
  Record<(typeof MOVING_GROUPS)[number], Readonly<Record<string, Readonly<Record<RouteEnd, string>>>>>
>;
/** How a group sent reads while nothing says where to: neither to a point nor along a route. */
const UNSENT_READINGS = { people: 'peopleNowhere', vehicles: 'vehiclesNowhere' } as const satisfies Readonly<
  Record<(typeof MOVING_GROUPS)[number], string>
>;
/** The readings of a group of kind `group` sent along a route: from its start, then from its end. */
const alongRoute = (group: (typeof MOVING_GROUPS)[number]) =>
  [ROUTE_READINGS[group].fromStart, ROUTE_READINGS[group].fromEnd].flatMap((byEnd) =>
    ROUTE_ENDS.map((end) => byEnd[end]),
  );
/** The readings of a group sent whose fighters attack what they meet on the way unless it goes
 *  peacefully: people wherever they go, vehicles only along a route, where siege engines attack. */
const ATTACKING_READINGS = [
  ...(['people', UNSENT_READINGS.people] as const),
  ...MOVING_GROUPS.flatMap(alongRoute),
];
type AttackingReading = (typeof ATTACKING_READINGS)[number];
const isAttacking = (reading: string): reading is AttackingReading =>
  (ATTACKING_READINGS as readonly string[]).includes(reading);
/** What the twin of an attacking reading for a group sent peacefully adds to its name. */
const PEACEFUL_READING = 'Peaceful';
const peacefully = <const Reading extends AttackingReading>(
  reading: Reading,
): `${Reading}${typeof PEACEFUL_READING}` => `${reading}${PEACEFUL_READING}`;
/** Every reading of a group sent: to a point by its kind, with no destination yet, along a route, then
 *  the peaceful twin of each attacking one. */
const SEND_READINGS = [
  ...MOVING_GROUPS,
  ...MOVING_GROUPS.map((group) => UNSENT_READINGS[group]),
  ...MOVING_GROUPS.flatMap(alongRoute),
  ...ATTACKING_READINGS.map(peacefully),
];
/** The field of a line sending a group that keeps everyone in it from attacking on the way. */
const PEACEFUL_FIELD = 'peaceful' satisfies FieldOf<ResultOf<'sendGroup'>>;

/** How a group `line` sends reads, whether it goes peacefully aside. */
function sentReading(line: ResultOf<'sendGroup'>, names: SentenceNames) {
  const group = groupKindIn(MOVING_GROUPS, line.group, names);
  if (line.destination === null) return UNSENT_READINGS[group];
  if (!isRouteId(line.destination)) return group;
  const start = line.fromEnd === true ? 'fromEnd' : 'fromStart';
  return ROUTE_READINGS[group][start][line.atEnd ?? STAYS_AT_END];
}

/** The fields of `line` that change nothing: those its opcode does not read, and `peaceful` of a group
 *  sent that attacks nothing on the way anyway, as vehicles sent to a point. */
export function unreadFields(line: ConditionLine | ActionLine, names: SentenceNames): readonly string[] {
  const unread = ignoredFields(line);
  if (line.kind !== 'sendGroup' || isAttacking(sentReading(line, names))) return unread;
  return [...unread, PEACEFUL_FIELD];
}

/** How a music line reads by its seat and how the music plays. */
const MUSIC_PLAY_READINGS = {
  seat: { loop: 'seat', once: 'seatOnce' },
  every: { loop: 'every', once: 'everyOnce' },
} as const;

/** How a page line reads by who is shown the page and whether their mission book then opens on it. */
const PAGE_READINGS = {
  every: { on: 'on', off: 'off' },
  seat: { on: 'seatOn', off: 'seatOff' },
} as const;

/** How a counting info line reads by who sees it and whether it counts its reader's enemies. */
const INFO_COUNT_READINGS = {
  own: { seat: 'seat', every: 'every' },
  enemies: { seat: 'seatEnemies', every: 'everyEnemies' },
} as const;

/** A counting info line's readings; one that names whose units it counts by a seat reads as its own. */
function byInfoCount() {
  return reads(
    [...Object.values(INFO_COUNT_READINGS.own), ...Object.values(INFO_COUNT_READINGS.enemies)],
    (line: { readonly seat: number | string | null; readonly countedSeat?: number | string | null }) =>
      INFO_COUNT_READINGS[line.countedSeat === COUNTED_ENEMIES ? 'enemies' : 'own'][
        line.seat === 'every' ? 'every' : 'seat'
      ],
  );
}

/** A counting info line's parts at rest: no second number, and its reader's own units. */
const INFO_COUNT_PARTS = { secondNumber: NO_SECOND, countedSeat: COUNTED_OWN } as const;

/** How a casualty count reads by what it tallies and from when. */
const CASUALTY_SINCE_READINGS = {
  start: { peopleLost: 'peopleLost', soldiersLost: 'soldiersLost', peopleKilled: 'peopleKilled' },
  activation: {
    peopleLost: 'peopleLostSinceOn',
    soldiersLost: 'soldiersLostSinceOn',
    peopleKilled: 'peopleKilledSinceOn',
  },
} as const;
const CASUALTY_READINGS = [
  ...Object.values(CASUALTY_SINCE_READINGS.start),
  ...Object.values(CASUALTY_SINCE_READINGS.activation),
] as const;

/** How a ring of area markers reads by its style, placed and taken away. */
const AREA_MARKER_READINGS = {
  plain: { on: 'plainOn', off: 'plainOff' },
  magicCircle: { on: 'magicOn', off: 'magicOff' },
  fireCircle: { on: 'fireOn', off: 'fireOff' },
} as const satisfies Readonly<Record<MarkerStyle, { readonly on: string; readonly off: string }>>;

const SPAWN = ['spawn', 'create'];
const UNLOCK = ['unlock', 'enable', 'allow', 'technology'];
const INFO = ['info', 'message'];
const HIGHLIGHT = ['highlight', 'tutorial', 'hint', 'pulse'];
const BUTTON = ['button', 'press', 'click', 'action', 'shortcut'];
const QUESTION = ['choice', 'pick', 'option', 'decision', 'dialogue', 'question', 'answer'];

export const GOAL_ROWS = {
  always: { category: 'flow', aliases: ['always'] },
  never: { category: 'flow', aliases: ['never'] },
  timePassed: { category: 'flow', aliases: ['time', 'timer', 'wait', 'delay'] },
  randomTimePassed: {
    category: 'flow',
    aliases: ['random', 'time', 'timer', 'minimum', 'least'],
    optional: { minSeconds: HALF_TIME_MIN_SECONDS },
    readings: reads(['half', 'bounded'] as const, (line: GoalOf<'randomTimePassed'>) =>
      (line.minSeconds ?? HALF_TIME_MIN_SECONDS) === HALF_TIME_MIN_SECONDS ? 'half' : 'bounded',
    ),
    figures: {
      // Without its fewest seconds the game draws from half the time, rounded down, up to the time.
      half: (line) => ({
        kind: 'time',
        field: 'seconds',
        seconds: line.seconds === null ? null : Math.floor(line.seconds / 2),
      }),
    },
  },
  ruleActive: { category: 'flow', aliases: ['mission', 'active'] },
  ruleLastHeld: { category: 'flow', aliases: ['mission', 'done'] },
  ruleHolds: { category: 'flow', aliases: ['mission', 'check'] },
  counterIs: {
    category: 'flow',
    readings: reads(
      LINE_CHOICES.counterComparison,
      (line: GoalOf<'counterIs'>) => line.comparison ?? 'atLeast',
    ),
    starts: { comparison: 'atLeast' },
    aliases: ['counter', 'variable', 'compare', 'score'],
  },
  chance: { category: 'flow', aliases: ['random', 'chance', 'probability', 'percent'] },

  seatDefeated: { category: 'players', aliases: ['dead', 'defeated', 'eliminated'] },
  stanceIs: { category: 'players', aliases: ['diplomacy', 'alliance', 'enemy'] },
  seatMet: { category: 'players', aliases: ['met', 'seen', 'contact'] },
  seatAttacked: { category: 'players', aliases: ['attack', 'hurt'] },
  buttonPressed: { category: 'players', aliases: BUTTON },
  questionAnswered: { category: 'players', aliases: QUESTION },

  inhabitantCount: { category: 'people', counted: 'count', aliases: ['population', 'settlers'] },
  soldierCount: { category: 'people', counted: 'count', aliases: ['army', 'warriors'] },
  personCount: {
    category: 'people',
    counted: 'count',
    ...COUNTED_GROUP,
    aliases: ['job', 'count', 'tag'],
  },
  housedCount: { category: 'people', counted: 'count', aliases: ['home', 'house'] },
  workerCount: {
    category: 'people',
    counted: 'count',
    aliases: ['job', 'workplace', 'worker'],
  },
  peopleHaveProfession: { category: 'people', aliases: ['job', 'profession'] },
  peopleCarryEquipment: {
    category: 'people',
    readings: reads(
      LINE_CHOICES.memberQuantifier,
      (line: GoalOf<'peopleCarryEquipment'>) => line.members ?? LINE_CHOICES.memberQuantifier[0],
    ),
    aliases: ['equipped', 'carry', 'wears', 'gear', 'weapon', 'armor', 'armour', 'potion', 'amulet', 'mead'],
  },
  groupGone: {
    category: 'people',
    readings: byGroup('group', EVERY_GROUP),
    aliases: ['died', 'dead', 'kill', 'die', 'animal', 'hunted', 'vehicle', 'ship', 'destroyed', 'house'],
  },
  groupHealthAtMost: {
    category: 'people',
    readings: reads(
      [...HEALTH_GROUPS, ...HEALTH_GROUPS.map((group) => BELOW_READINGS[group])],
      (line: GoalOf<'groupHealthAtMost'>, names) => {
        const group = groupKindIn(HEALTH_GROUPS, line.group, names);
        return line.comparison === 'below' ? BELOW_READINGS[group] : group;
      },
    ),
    aliases: ['health', 'hitpoints', 'hp', 'wounded', 'damaged', 'hurt', 'vehicle', 'house', 'below', 'less'],
  },
  casualtyCount: {
    category: 'people',
    counted: 'count',
    readings: reads(
      CASUALTY_READINGS,
      (line: GoalOf<'casualtyCount'>) =>
        CASUALTY_SINCE_READINGS[line.since ?? 'start'][line.tally ?? 'peopleLost'],
    ),
    starts: { tally: 'peopleLost' },
    aliases: ['died', 'losses', 'killed', 'kill'],
  },
  animalCount: {
    category: 'people',
    counted: 'count',
    readings: bySeat('seat', 'wild'),
    aliases: ['animal', 'herd', 'wild'],
  },

  seatInArea: { category: 'places', aliases: ['reach', 'enter', 'arrive'] },
  groupInArea: {
    category: 'places',
    readings: byGroup('group', MOVING_GROUPS),
    aliases: ['reach', 'enter', 'arrive', 'vehicle', 'ship'],
  },
  groupNear: {
    category: 'places',
    counted: 'range',
    readings: reads(
      [
        'peopleNearPeople',
        'vehiclesNearPeople',
        'peopleNearVehicles',
        'vehiclesNearVehicles',
        'peopleNearBuildings',
        'vehiclesNearBuildings',
      ],
      (line: GoalOf<'groupNear'>, names) =>
        NEAR_READINGS[groupKindIn(MOVING_GROUPS, line.group, names)][
          groupKindIn(['people', 'vehicles', 'buildings'], line.otherGroup, names)
        ],
    ),
    aliases: ['near', 'meet', 'distance', 'house', 'vehicle'],
  },
  seatNearPeople: { category: 'places', counted: 'range', aliases: ['near', 'distance'] },
  seatNearBuildings: {
    category: 'places',
    counted: 'range',
    aliases: ['near', 'distance', 'house', 'village', 'reach', 'enter'],
  },
  soldierCountInArea: { category: 'places', counted: 'count', aliases: ['army', 'warriors'] },
  civilianCountInArea: { category: 'places', counted: 'count', aliases: ['civilians', 'settlers'] },
  animalCountInArea: {
    category: 'places',
    counted: 'count',
    readings: bySeat('seat', 'wild'),
    aliases: ['animal', 'herd'],
  },
  pointRevealed: { category: 'places', aliases: ['explore', 'fog', 'seen', 'reveal'] },
  groupRevealed: {
    category: 'places',
    readings: byGroup('group', EVERY_GROUP),
    aliases: ['explore', 'fog', 'seen', 'animal', 'vehicle', 'ship', 'house'],
  },
  seatBuildingRevealed: {
    category: 'places',
    aliases: ['explore', 'fog', 'seen', 'found', 'discover', 'house', 'village', 'contact'],
  },
  signpostInArea: { category: 'places', aliases: ['guide', 'signpost'] },
  peopleOnLand: { category: 'places', aliases: ['continent', 'island', 'land'] },

  vehicleCount: {
    category: 'vehicles',
    counted: 'count',
    ...COUNTED_GROUP,
    aliases: ['vehicle', 'ship', 'count', 'tag'],
  },
  vehicleCountInArea: { category: 'vehicles', counted: 'count', aliases: ['vehicle', 'ship'] },
  goodsAmountInVehiclesInArea: { category: 'vehicles', aliases: ['vehicle', 'cargo', 'ship'] },
  peopleAboard: { category: 'vehicles', aliases: ['vehicle', 'aboard', 'ship'] },

  buildingCount: { category: 'buildings', ...COUNTED_GROUP, aliases: ['house', 'build'] },
  buildingCountInArea: { category: 'buildings', aliases: ['house', 'build'] },
  buildingOnLand: { category: 'buildings', aliases: ['house', 'continent', 'island'] },
  seatDefenceless: {
    category: 'buildings',
    aliases: ['defence', 'defense', 'tower', 'barracks', 'headquarters', 'destroyed'],
  },

  tributePaid: { category: 'goods', aliases: ['tribute', 'pay', 'trade'] },
  goodsAmountInArea: { category: 'goods', aliases: ['goods', 'deliver', 'bring'] },
  goodsAmountInBuildingsInArea: { category: 'goods', aliases: ['goods', 'stock'] },
  goodsAmount: { category: 'goods', aliases: ['goods', 'stock'] },
  goodsAmountInGroup: {
    category: 'goods',
    readings: byGroup('group', ['vehicles', 'buildings']),
    aliases: ['goods', 'stock', 'house', 'vehicle', 'cargo', 'ship'],
  },
  tradedGoodsAmount: { category: 'goods', counted: 'amount', aliases: ['trade', 'merchant'] },
  goodProducible: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: ['produce', 'technology'] },
  professionDiscovered: { category: 'goods', aliases: ['job', 'technology'] },
  chestInArea: { category: 'goods', aliases: ['chest', 'treasure'] },

  objectAtPoint: { category: 'map', aliases: ['landscape', 'object'] },
  constructionSignAtPoint: { category: 'map', aliases: ['landscape', 'construction', 'sign'] },
} as const satisfies { readonly [Op in ConditionKind]: Row<GoalOf<Op>> };

export const RESULT_ROWS = {
  switchOnRule: { category: 'flow', aliases: ['mission', 'activate', 'start'] },
  switchOffRule: { category: 'flow', aliases: ['mission', 'deactivate', 'stop'] },
  switchOffAllRules: { category: 'flow', aliases: ['mission', 'stop', 'end'] },
  switchOnRandomRules: {
    category: 'flow',
    counted: 'count',
    starts: { count: ONE_RULE },
    aliases: ['random', 'mission', 'activate', 'pick', 'event'],
  },
  runRuleActions: { category: 'flow', aliases: ['mission', 'run', 'call', 'execute', 'reuse', 'procedure'] },
  setCounter: { category: 'flow', aliases: ['counter', 'variable', 'set', 'score', 'reset'] },
  addToCounter: {
    category: 'flow',
    readings: reads(
      LINE_CHOICES.counterOperation,
      (line: ResultOf<'addToCounter'>) => line.operation ?? 'add',
    ),
    aliases: ['counter', 'variable', 'add', 'increment', 'subtract', 'multiply', 'divide', 'score'],
  },
  movePlace: { category: 'flow', aliases: ['place', 'position', 'remember', 'coordinates', 'where'] },
  nothing: { category: 'flow', aliases: ['nothing', 'empty'] },

  winMatch: { category: 'ending', aliases: ['win', 'victory'] },
  loseMatch: { category: 'ending', aliases: ['lose', 'defeat', 'fail'] },
  endMap: { category: 'ending', aliases: ['exit', 'quit', 'end'] },
  travelToMap: {
    category: 'ending',
    readings: reads(['subMap', 'separate'], (line: ResultOf<'travelToMap'>) =>
      typeof line.map === 'object' && line.map !== null ? 'separate' : 'subMap',
    ),
    aliases: ['submission', 'sub-mission'],
  },
  returnToMainMap: { category: 'ending', aliases: ['submission', 'sub-mission', 'return'] },
  unlockMap: { category: 'ending', aliases: ['campaign', 'unlock'] },
  // The words of a film find the map's own film first (`playVideo`); this line finds them in its text.
  endMapWithFilm: { category: 'ending', aliases: ['campaign', 'ending', 'finale'] },

  setStance: { category: 'players', aliases: ['diplomacy', 'alliance', 'war', 'peace'] },
  setStanceLocked: { category: 'players', readings: byFlag('locked'), aliases: ['diplomacy'] },
  setSeatLootless: {
    category: 'players',
    readings: byFlag('lootless'),
    aliases: ['loot', 'drop', 'death', 'fallen', 'gear', 'spoils'],
  },
  transferEverything: { category: 'players', aliases: ['owner', 'join', 'takeover'] },
  transferEverythingInArea: { category: 'players', aliases: ['owner', 'join', 'takeover'] },
  setSignal: {
    category: 'players',
    readings: byFlag('raised'),
    aliases: ['external', 'flag', 'ai'],
    computerSeat: true,
  },
  stopPeople: { category: 'players', aliases: ['stop', 'halt'] },

  spawnPeople: {
    category: 'people',
    optional: SPAWN_PARTS,
    starts: { count: ONE_PERSON },
    aliases: [...SPAWN, 'soldiers', 'army'],
  },
  spawnAnimal: {
    category: 'people',
    optional: { seat: 'wild', into: NO_GROUP, age: ADULT_ANIMAL, behavior: NO_TRAITS },
    aliases: [...SPAWN, 'animal', 'herd'],
  },
  removeGroup: {
    category: 'people',
    readings: byGroup('group', EVERY_GROUP),
    aliases: ['remove', 'delete', 'animal', 'vehicle', 'house', 'destroy'],
  },
  removePeopleInArea: { category: 'people', aliases: ['remove', 'clear'] },
  transferGroup: {
    category: 'people',
    readings: byGroup('group', ['people', 'vehicles', 'buildings']),
    aliases: ['owner', 'join', 'vehicle', 'house'],
  },
  transferAnimalsInArea: {
    category: 'people',
    readings: reads(['seats', 'fromWild'], (line: ResultOf<'transferAnimalsInArea'>) =>
      line.from === 'wild' ? 'fromWild' : 'seats',
    ),
    aliases: ['animal', 'owner', 'tame'],
  },
  groupPeopleInArea: { category: 'people', readings: GROUPED, aliases: ['tag', 'group'] },
  groupPeopleOfSeat: { category: 'people', readings: GROUPED, aliases: ['tag', 'group'] },
  setPeopleBehavior: {
    category: 'people',
    readings: reads(['on', 'off', 'marked', 'unmarked'], (line: ResultOf<'setPeopleBehavior'>) => {
      const marker = line.behavior?.length === 1 && line.behavior[0] === MARKER_TRAIT;
      if (line.active === false) return marker ? 'unmarked' : 'off';
      return marker ? 'marked' : 'on';
    }),
    aliases: ['behaviour', 'flags', 'marker', 'import'],
  },
  setSeatPeopleBehavior: { category: 'people', readings: byFlag('active'), aliases: ['behaviour', 'flags'] },
  healPeopleInArea: { category: 'people', aliases: ['heal', 'health'] },
  damagePeopleInArea: {
    category: 'people',
    counted: 'amount',
    readings: reads(
      [...Object.values(SEAT_UNIT_READINGS.seat), ...Object.values(SEAT_UNIT_READINGS.every)],
      (line: ResultOf<'damagePeopleInArea'>) =>
        SEAT_UNIT_READINGS[line.seat === 'every' ? 'every' : 'seat'][line.unit ?? IN_POINTS],
    ),
    starts: { unit: IN_POINTS },
    aliases: ['damage', 'hurt', 'wound', 'hp', 'health', 'plague', 'poison'],
  },
  healPeopleInAreaBy: {
    category: 'people',
    counted: 'amount',
    readings: reads(
      Object.values(SEAT_HEAL_READINGS).flatMap((byReach) =>
        Object.values(byReach).flatMap((byUnit) => Object.values(byUnit)),
      ),
      (line: ResultOf<'healPeopleInAreaBy'>) =>
        SEAT_HEAL_READINGS[line.seat === 'every' ? 'every' : 'seat'][
          line.beyondFull === true ? 'beyond' : 'full'
        ][line.unit ?? IN_POINTS],
    ),
    starts: { unit: IN_POINTS, beyondFull: false },
    aliases: ['heal', 'health', 'hp', 'cure', 'blessing'],
  },
  damagePeople: {
    category: 'people',
    counted: 'amount',
    readings: BY_UNIT,
    starts: { unit: IN_POINTS },
    aliases: ['damage', 'hurt', 'wound', 'hp', 'health', 'plague', 'poison'],
  },
  killPeople: {
    category: 'people',
    readings: AREA_OR_WHOLE_MAP,
    aliases: ['kill', 'death', 'die', 'slay', 'execute', 'dead', 'corpse', 'group'],
  },
  dressPeople: {
    category: 'people',
    aliases: ['dress', 'clothing', 'clothes', 'outfit', 'look', 'palette', 'colour', 'costume', 'group'],
  },
  healPeople: {
    category: 'people',
    counted: 'amount',
    readings: HEAL_READINGS,
    starts: { unit: IN_POINTS, beyondFull: false },
    aliases: ['heal', 'health', 'hp', 'cure', 'blessing'],
  },
  setPeopleBehaviorInArea: {
    category: 'people',
    optional: { seconds: FOR_GOOD },
    readings: reads(
      [...Object.values(SEAT_FLAG_READINGS.seat), ...Object.values(SEAT_FLAG_READINGS.every)],
      (line: ResultOf<'setPeopleBehaviorInArea'>) =>
        SEAT_FLAG_READINGS[line.seat === 'every' ? 'every' : 'seat'][line.active === false ? 'off' : 'on'],
    ),
    starts: { active: true },
    aliases: ['behaviour', 'flags', 'slow', 'invulnerable', 'passive', 'timed'],
  },
  applyEffectInArea: {
    category: 'people',
    readings: bySeat('seat', 'every'),
    starts: { effect: 'frost' },
    aliases: ['effect', 'frost', 'freeze', 'chill', 'blizzard', 'storm', 'cold', 'slow'],
  },
  applyEffectToPeople: {
    category: 'people',
    starts: { effect: 'frost' },
    aliases: ['effect', 'frost', 'freeze', 'chill', 'cold', 'slow'],
  },
  equipPeople: {
    category: 'people',
    optional: { sharePct: SHARE_WHOLE_PCT },
    aliases: ['equip', 'gear', 'arm', 'weapon', 'armour', 'armor', 'potion', 'amulet', 'mead', 'share'],
  },
  replacePeopleWeapon: {
    category: 'people',
    aliases: ['weapon', 'rearm', 'upgrade', 'replace', 'swap', 'arm'],
  },
  setPeopleMaxHitpoints: { category: 'people', aliases: ['hitpoints', 'health', 'life', 'hp', 'body'] },
  setPeopleScale: { category: 'people', aliases: ['size', 'scale', 'height', 'growth', 'body', 'giant'] },
  setPeopleFrostBlows: {
    category: 'people',
    readings: byFlag('active'),
    aliases: ['frost', 'freeze', 'chill', 'cold', 'ice', 'blow'],
  },
  setPeopleFightExperience: {
    category: 'people',
    aliases: ['experience', 'veteran', 'fight', 'combat', 'training', 'xp'],
  },
  turnPeopleIntoAnimals: {
    category: 'people',
    aliases: ['animal', 'shape', 'shapeshift', 'transform', 'turn', 'bear', 'wolf'],
  },
  turnAnimalsIntoPeople: {
    category: 'people',
    aliases: ['animal', 'people', 'human', 'shape', 'shapeshift', 'transform', 'turn', 'back'],
  },
  namePerson: { category: 'people', aliases: ['name', 'hero'] },

  sendGroup: {
    category: 'places',
    readings: reads(SEND_READINGS, (line: ResultOf<'sendGroup'>, names) => {
      const reading = sentReading(line, names);
      return line.peaceful === true && isAttacking(reading) ? peacefully(reading) : reading;
    }),
    aliases: [
      'send',
      'walk',
      'march',
      'attack',
      'vehicle',
      'ship',
      'route',
      'path',
      'waypoint',
      'patrol',
      'loop',
    ],
  },
  teleportPeople: {
    category: 'places',
    figures: { most: () => count(MISSION_TELEPORT_HUMANS) },
    counted: 'most',
    aliases: ['teleport', 'move'],
  },
  teleportSeatFromArea: {
    category: 'places',
    figures: {
      mostPeople: () => count(MISSION_TELEPORT_HUMANS),
      mostVehicles: () => count(MISSION_TELEPORT_VEHICLES),
    },
    aliases: ['teleport', 'move'],
  },
  revealArea: {
    category: 'places',
    readings: AREA_OR_WHOLE_MAP,
    aliases: ['explore', 'reveal', 'fog'],
  },
  revealAreaFor: { category: 'places', aliases: ['explore', 'reveal', 'fog', 'show', 'glimpse', 'scout'] },
  limitSight: {
    category: 'places',
    readings: bySeat('seat', 'every'),
    aliases: ['sight', 'vision', 'blind', 'fog', 'view', 'night', 'see'],
  },
  sendAnimals: {
    category: 'places',
    aliases: ['send', 'animal', 'herd', 'pasture', 'graze', 'leash', 'roam'],
  },
  setAnimalsHoldPlace: {
    category: 'people',
    readings: byFlag('active'),
    aliases: ['animal', 'hold', 'stay', 'stand', 'guard', 'place', 'position'],
  },

  spawnVehicle: {
    category: 'vehicles',
    readings: byFlag('withCaptain'),
    optional: { tribe: SEAT_TRIBE, into: NO_GROUP },
    aliases: [...SPAWN, 'vehicle', 'ship'],
  },
  dockVehicles: { category: 'vehicles', aliases: ['vehicle', 'ship', 'dock', 'landing'] },
  setVehicleHitpoints: {
    category: 'vehicles',
    counted: 'value',
    readings: BY_UNIT,
    starts: { unit: IN_POINTS },
    aliases: ['vehicle', 'ship', 'hitpoints', 'hp', 'health', 'damage', 'repair'],
  },
  embarkPeople: { category: 'vehicles', aliases: ['vehicle', 'ship', 'board', 'embark'] },
  disembarkPeople: { category: 'vehicles', aliases: ['vehicle', 'ship', 'disembark', 'landing'] },
  removeVehiclesCapped: {
    category: 'vehicles',
    readings: byFlag('withCrew'),
    figures: { most: () => count(MISSION_REMOVED_VEHICLES) },
    counted: 'most',
    aliases: ['vehicle', 'remove'],
  },
  regroupVehicles: {
    category: 'vehicles',
    readings: reads(['group', 'leave'], (line: ResultOf<'regroupVehicles'>) =>
      line.into === NO_GROUP ? 'leave' : 'group',
    ),
    aliases: ['vehicle', 'tag', 'group'],
  },
  groupVehiclesInArea: { category: 'vehicles', readings: GROUPED, aliases: ['vehicle', 'tag', 'group'] },
  groupVehiclesOnLand: {
    category: 'vehicles',
    readings: GROUPED,
    aliases: ['vehicle', 'tag', 'continent'],
  },

  spawnBuilding: {
    category: 'buildings',
    readings: byFlag('built'),
    optional: { into: NO_GROUP },
    aliases: [...SPAWN, 'house', 'build'],
  },
  damageBuildingsInArea: {
    category: 'buildings',
    counted: 'amount',
    readings: BY_UNIT,
    optional: { except: NO_GROUP },
    aliases: ['house', 'damage', 'hp', 'percent'],
  },
  repairBuildings: {
    category: 'buildings',
    counted: 'amount',
    readings: BY_UNIT,
    starts: { unit: IN_POINTS },
    aliases: ['house', 'repair', 'mend', 'hp', 'health'],
  },
  setBuildingHitpoints: {
    category: 'buildings',
    counted: 'value',
    readings: BY_UNIT,
    starts: { unit: IN_POINTS },
    aliases: ['house', 'hitpoints', 'hp', 'health', 'damage', 'repair'],
  },
  setBuildingLevel: {
    category: 'buildings',
    fromOne: ['level'],
    aliases: ['house', 'upgrade', 'level'],
  },
  setBuildingBehavior: {
    category: 'buildings',
    readings: reads(
      ['shielded', 'exposed', 'otherOn', 'otherOff'],
      (line: ResultOf<'setBuildingBehavior'>) => {
        const known = line.trait === INDESTRUCTIBLE;
        if (line.active === false) return known ? 'exposed' : 'otherOff';
        return known ? 'shielded' : 'otherOn';
      },
    ),
    aliases: ['house', 'indestructible', 'flag'],
  },
  setBuildingOverlay: { category: 'buildings', readings: byFlag('shown'), aliases: ['house', 'overlay'] },
  setBuildBanInArea: {
    category: 'buildings',
    readings: byFlag('forbidden'),
    aliases: ['build', 'forbid'],
  },
  setGateOpen: { category: 'buildings', readings: byFlag('open'), aliases: ['gate', 'wall'] },

  openTribute: { category: 'goods', aliases: ['tribute', 'trade', 'price'] },
  addTributeGoods: { category: 'goods', aliases: ['tribute', 'trade', 'price'] },
  withdrawTribute: { category: 'goods', aliases: ['tribute', 'trade'] },
  addGoodsToGroup: {
    category: 'goods',
    readings: byGroup('group', ['buildings', 'vehicles']),
    aliases: ['goods', 'reward', 'give', 'cargo', 'vehicle'],
  },
  addGoodsToStock: { category: 'goods', aliases: ['goods', 'reward', 'give'] },
  addGoodsInArea: {
    category: 'goods',
    readings: byFlag('housesFirst'),
    aliases: ['goods', 'drop', 'give'],
  },
  removeGoodsInArea: {
    category: 'goods',
    readings: byFlag('housesFirst'),
    aliases: ['goods', 'take'],
  },
  discoverHouseType: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'house'] },
  allowHouseType: {
    category: 'goods',
    optional: { tribe: SEAT_TRIBE },
    aliases: [...UNLOCK, 'house', 'ban'],
  },
  discoverProfession: { category: 'goods', aliases: [...UNLOCK, 'job'] },
  allowProfession: { category: 'goods', aliases: [...UNLOCK, 'job', 'ban'] },
  discoverGood: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'good'] },
  allowGood: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'good', 'ban'] },
  dropChest: {
    category: 'goods',
    readings: reads(['point', 'anywhere'], (line: ResultOf<'dropChest'>) =>
      line.point === 'anywhere' ? 'anywhere' : 'point',
    ),
    aliases: ['chest', 'treasure', 'reward'],
  },
  placeChest: {
    category: 'goods',
    readings: reads(['place', 'force'], (line: ResultOf<'placeChest'>) =>
      line.force === true ? 'force' : 'place',
    ),
    aliases: ['chest', 'treasure', 'reward'],
  },

  placeObject: {
    category: 'map',
    readings: reads(['place', 'force', 'clear'], (line: ResultOf<'placeObject'>) =>
      line.size === CLEARING_SIZE ? 'clear' : line.force === true ? 'force' : 'place',
    ),
    optional: { size: SINGLE_SIZE },
    aliases: ['object', 'object', 'plate'],
  },
  removeObject: { category: 'map', aliases: ['landscape', 'object', 'remove', 'path'] },
  spawnFish: {
    category: 'map',
    counted: 'amount',
    aliases: ['fish', 'shoal', 'swarm', 'water', 'food', 'fisher'],
  },
  removeFishInArea: { category: 'map', aliases: ['fish', 'shoal', 'swarm', 'water', 'remove'] },
  removeObjectsInArea: {
    category: 'map',
    readings: reads(
      LINE_CHOICES.removalObjects,
      (line: ResultOf<'removeObjectsInArea'>) => line.objects ?? 'all',
    ),
    starts: { objects: 'all' },
    aliases: [
      'landscape',
      'object',
      'remove',
      'clear',
      'blocker',
      'block',
      'path',
      'effect',
      'fx',
      'wave',
      'smoke',
      'fog',
      'waterfall',
      'fire',
    ],
  },
  removeObjectType: {
    category: 'map',
    readings: AREA_OR_WHOLE_MAP,
    aliases: ['landscape', 'object', 'remove', 'clear', 'tree', 'every', 'all', 'type', 'map'],
  },
  tintArea: {
    category: 'map',
    readings: reads(['all', 'land'], (line: ResultOf<'tintArea'>) =>
      line.landOnly === true ? 'land' : 'all',
    ),
    starts: { landOnly: false },
    aliases: ['vertex', 'color', 'colour', 'tint'],
  },
  setWeather: {
    category: 'map',
    readings: reads(['rain', 'snow', 'clear'], (line: ResultOf<'setWeather'>) => {
      if (line.density === NO_DENSITY) return 'clear';
      return line.weather === 'snow' ? 'snow' : 'rain';
    }),
    aliases: ['weather', 'rain', 'snow'],
  },
  setDarkness: { category: 'map', aliases: ['darkness', 'dark', 'night', 'dusk', 'light'] },

  showPage: {
    category: 'messages',
    // A line that names no seat, as the original's do, shows the page to every seat.
    readings: reads(
      [...Object.values(PAGE_READINGS.every), ...Object.values(PAGE_READINGS.seat)],
      (line: ResultOf<'showPage'>) =>
        PAGE_READINGS[line.seat === undefined || line.seat === 'every' ? 'every' : 'seat'][
          line.current === false ? 'off' : 'on'
        ],
    ),
    aliases: ['cutscene', 'briefing'],
  },
  setRuleVisible: {
    category: 'messages',
    readings: byFlag('visible'),
    aliases: ['visible', 'goal', 'objective'],
  },
  playSound: {
    category: 'messages',
    // A line that names no seat, as the original's do, plays for every seat.
    readings: reads(['seat', 'every'] as const, (line: ResultOf<'playSound'>) =>
      line.seat === undefined || line.seat === 'every' ? 'every' : 'seat',
    ),
    optional: { point: EVERYWHERE },
    aliases: ['sound', 'audio', 'recording', 'voice', 'file'],
  },
  moveCamera: { category: 'messages', aliases: ['camera', 'view'] },
  fixCamera: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { seconds: FOR_GOOD },
    aliases: ['camera', 'view', 'fix', 'lock', 'hold', 'freeze', 'cinematic'],
  },
  unfixCamera: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    aliases: ['camera', 'view', 'unfix', 'unlock', 'release'],
  },
  selectPerson: {
    category: 'messages',
    readings: reads(['untagged', 'group'] as const, (line: ResultOf<'selectPerson'>) =>
      untaggedKind(line.people) === 'people' ? 'untagged' : 'group',
    ),
    aliases: ['camera', 'select', 'follow'],
  },
  startEarthquake: { category: 'messages', aliases: ['earthquake', 'quake', 'shake'] },
  setScreenMarker: {
    category: 'messages',
    readings: reads(['place', 'clear'], (line: ResultOf<'setScreenMarker'>) =>
      line.point === 'clear' ? 'clear' : 'place',
    ),
    aliases: ['marker', 'gui'],
  },
  setAreaMarkers: {
    category: 'messages',
    readings: reads(
      Object.values(AREA_MARKER_READINGS).flatMap(({ on, off }) => [on, off]),
      (line: ResultOf<'setAreaMarkers'>) => {
        const { on, off } = AREA_MARKER_READINGS[line.style ?? 'plain'];
        return line.placed === false ? off : on;
      },
    ),
    optional: { step: EVERY_MARKER },
    starts: { style: 'plain' },
    aliases: ['marker', 'circle', 'ring', 'magic', 'fire', 'flame'],
  },
  setStorySign: {
    category: 'messages',
    readings: byFlag('placed'),
    aliases: ['marker', 'import'],
  },
  showInfoText: { category: 'messages', readings: bySeat('seat', 'every'), aliases: INFO },
  clearInfoLine: { category: 'messages', readings: bySeat('seat', 'every'), aliases: INFO },
  showInfoGoodsAmountInArea: {
    category: 'messages',
    readings: byInfoCount(),
    optional: INFO_COUNT_PARTS,
    aliases: [...INFO, 'counter', 'goods'],
  },
  showInfoBuildingCountInArea: {
    category: 'messages',
    readings: byInfoCount(),
    optional: INFO_COUNT_PARTS,
    aliases: [...INFO, 'counter', 'house'],
  },
  showInfoPersonCountInArea: {
    category: 'messages',
    readings: byInfoCount(),
    optional: INFO_COUNT_PARTS,
    aliases: [...INFO, 'counter'],
  },
  showInfoSoldierCountInArea: {
    category: 'messages',
    readings: byInfoCount(),
    optional: INFO_COUNT_PARTS,
    aliases: [...INFO, 'counter', 'army'],
  },
  showInfoAnimalCountInArea: {
    category: 'messages',
    readings: byInfoCount(),
    optional: INFO_COUNT_PARTS,
    aliases: [...INFO, 'counter', 'animal'],
  },
  showInfoCounter: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { secondNumber: NO_SECOND },
    aliases: [...INFO, 'counter', 'variable', 'score'],
  },
  showInfoCountdown: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    aliases: [...INFO, 'countdown', 'timer', 'time', 'clock'],
  },
  showNotice: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { description: NO_DESCRIPTION },
    aliases: ['notice', 'banner', 'announce', 'title', 'message', 'screen'],
  },
  highlightControl: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { text: NO_DESCRIPTION },
    aliases: [...HIGHLIGHT, 'button', 'control', 'interface', 'menu'],
  },
  highlightBuilding: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { text: NO_DESCRIPTION },
    aliases: [...HIGHLIGHT, 'building', 'construction', 'build'],
  },
  highlightPeople: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { text: NO_DESCRIPTION },
    aliases: [...HIGHLIGHT, 'people', 'settler', 'group', 'arrows'],
  },
  clearHighlights: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    aliases: [...HIGHLIGHT, 'clear', 'remove'],
  },
  showButton: { category: 'messages', readings: bySeat('seat', 'every'), aliases: [...BUTTON, 'show'] },
  hideButton: { category: 'messages', readings: bySeat('seat', 'every'), aliases: [...BUTTON, 'hide'] },
  lockButton: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { text: NO_DESCRIPTION },
    aliases: [...BUTTON, 'lock', 'disable', 'grey'],
  },
  unlockButton: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    aliases: [...BUTTON, 'unlock', 'enable'],
  },
  askQuestion: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    aliases: [...QUESTION, 'ask', 'window'],
  },
  closeQuestion: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    aliases: [...QUESTION, 'close', 'withdraw', 'cancel', 'window'],
  },
  playMusic: {
    category: 'messages',
    readings: reads(
      [...Object.values(MUSIC_PLAY_READINGS.seat), ...Object.values(MUSIC_PLAY_READINGS.every)],
      (line: ResultOf<'playMusic'>) =>
        MUSIC_PLAY_READINGS[line.seat === 'every' ? 'every' : 'seat'][line.play ?? 'loop'],
    ),
    aliases: ['music', 'song', 'soundtrack', 'audio', 'recording'],
  },
  playVideo: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    aliases: ['film', 'video', 'movie', 'cutscene', 'cinematic', 'clip', 'scene'],
  },
} as const satisfies { readonly [Op in ActionKind]: Row<ResultOf<Op>> };

/**
 * The conditions that read in words of their own as the one condition of a rule that requires none of
 * its conditions: a count as „fewer than”, a presence as „nobody”, a state as its opposite. Each says
 * exactly that the condition fails, its judging effects included; any other kind reads behind the
 * rule's words that deny it.
 */
export const NEGATED_GOALS = [
  'timePassed',
  'ruleActive',
  'ruleLastHeld',
  'ruleHolds',
  'seatDefeated',
  'buttonPressed',
  'questionAnswered',
  'inhabitantCount',
  'soldierCount',
  'personCount',
  'housedCount',
  'workerCount',
  'groupGone',
  'casualtyCount',
  'animalCount',
  'seatInArea',
  'groupInArea',
  'soldierCountInArea',
  'civilianCountInArea',
  'animalCountInArea',
  'groupRevealed',
  'seatBuildingRevealed',
  'peopleOnLand',
  'vehicleCount',
  'vehicleCountInArea',
  'goodsAmountInVehiclesInArea',
  'peopleAboard',
  'buildingCount',
  'buildingCountInArea',
  'seatDefenceless',
  'tributePaid',
  'goodsAmountInArea',
  'goodsAmountInBuildingsInArea',
  'goodsAmount',
  'goodsAmountInGroup',
  'tradedGoodsAmount',
  'chestInArea',
  'counterIs',
] as const satisfies readonly ConditionKind[];
export type NegatedKind = (typeof NEGATED_GOALS)[number];
const NEGATED: ReadonlySet<ConditionKind> = new Set(NEGATED_GOALS);

/** Whether a condition of `kind` reads in words of its own as failing ({@link NEGATED_GOALS}). */
export function isNegated(kind: ConditionKind): kind is NegatedKind {
  return NEGATED.has(kind);
}

/** The goods conditions that fail whatever the amount where nothing holds the good: no building of the
 *  seat stocks it, or the group has no member. */
const FAIL_WITHOUT_HOLDER: ReadonlySet<ConditionKind> = new Set(['goodsAmount', 'goodsAmountInGroup']);
/** The field of a goods condition's amount. */
const AMOUNT_FIELD = 'amount';

/** Whether `line` asks for none of a good and can still fail, so its words as failing, „less than 0”,
 *  would read as never; the rule's words that deny it read it instead. */
export function failsAskingNone(line: ConditionLine): boolean {
  return FAIL_WITHOUT_HOLDER.has(line.kind) && storedIn(line, AMOUNT_FIELD) === 0;
}

/** Sentences that stand for two lines the editor writes together:
 *  `first`, then `second` with the same attitude or names, read from the fields of the first. A
 *  shortcut `onByDefault` is what a picker entry of its first line writes. */
export const SHORTCUT_ROWS = {
  /** A toward B, then B toward A, on by default. */
  bothWays: { first: 'setStance', second: 'setStance', onByDefault: true },
  unlockHouse: { first: 'allowHouseType', second: 'discoverHouseType', onByDefault: false },
  unlockJob: { first: 'allowProfession', second: 'discoverProfession', onByDefault: false },
  unlockGood: { first: 'allowGood', second: 'discoverGood', onByDefault: false },
} as const satisfies Readonly<
  Record<string, { readonly first: ActionKind; readonly second: ActionKind; readonly onByDefault: boolean }>
>;
export type Shortcut = keyof typeof SHORTCUT_ROWS;

/**
 * Kinds the format keeps apart that an author picks as one: the picker's shelves show one entry of a
 * family, and a line switches to another kind of its family in place (`switchedLine`). Each lists its
 * kinds in the order its chooser does, the head first, which stands for the family wherever a shelf
 * holds it.
 */
export const GOAL_FAMILIES = {
  headCount: [
    'inhabitantCount',
    'soldierCount',
    'personCount',
    'workerCount',
    'housedCount',
    'buildingCount',
    'vehicleCount',
    'animalCount',
  ],
  areaCount: [
    'soldierCountInArea',
    'civilianCountInArea',
    'buildingCountInArea',
    'vehicleCountInArea',
    'animalCountInArea',
  ],
  goodsAmount: [
    'goodsAmount',
    'goodsAmountInArea',
    'goodsAmountInBuildingsInArea',
    'goodsAmountInVehiclesInArea',
    'goodsAmountInGroup',
  ],
  ruleState: ['ruleLastHeld', 'ruleActive', 'ruleHolds'],
} as const satisfies Readonly<Record<string, readonly ConditionKind[]>>;

/** As {@link GOAL_FAMILIES}, for actions. */
export const RESULT_FAMILIES = {
  spawn: ['spawnPeople', 'spawnVehicle', 'spawnBuilding', 'spawnAnimal', 'placeObject', 'placeChest'],
  transfer: ['transferGroup', 'transferEverything', 'transferEverythingInArea', 'transferAnimalsInArea'],
  allow: ['allowHouseType', 'allowProfession', 'allowGood'],
  discover: ['discoverHouseType', 'discoverProfession', 'discoverGood'],
  grouping: [
    'groupPeopleInArea',
    'groupPeopleOfSeat',
    'groupVehiclesInArea',
    'groupVehiclesOnLand',
    'regroupVehicles',
  ],
  infoLine: [
    'showInfoText',
    'showInfoPersonCountInArea',
    'showInfoSoldierCountInArea',
    'showInfoBuildingCountInArea',
    'showInfoAnimalCountInArea',
    'showInfoGoodsAmountInArea',
    'showInfoCounter',
    'showInfoCountdown',
    'clearInfoLine',
  ],
  counter: ['addToCounter', 'setCounter'],
  camera: ['moveCamera', 'fixCamera', 'unfixCamera'],
} as const satisfies Readonly<Record<string, readonly ActionKind[]>>;
export type Family = keyof typeof GOAL_FAMILIES | keyof typeof RESULT_FAMILIES;

/** A family and its kinds, in its order. */
export interface FamilyKinds {
  readonly family: Family;
  readonly kinds: readonly string[];
}

/** The family of each kind of a table, by kind. */
function familiesByKind(
  families: Readonly<Record<string, readonly string[]>>,
): ReadonlyMap<string, FamilyKinds> {
  const byKind = new Map<string, FamilyKinds>();
  for (const [family, kinds] of Object.entries(families)) {
    // Every key came from a families table.
    for (const kind of kinds) byKind.set(kind, { family: family as Family, kinds });
  }
  return byKind;
}
const GOAL_FAMILY_OF = familiesByKind(GOAL_FAMILIES);
const RESULT_FAMILY_OF = familiesByKind(RESULT_FAMILIES);

/** The family a condition or an action of `kind` belongs to; null for a kind of none. */
export function familyOf(table: 'goals' | 'results', kind: string): FamilyKinds | null {
  return (table === 'goals' ? GOAL_FAMILY_OF : RESULT_FAMILY_OF).get(kind) ?? null;
}

/** One entry of the picker. */
export type CatalogueEntry =
  | { readonly table: 'goals'; readonly kind: ConditionKind }
  | { readonly table: 'results'; readonly kind: ActionKind }
  | { readonly table: 'shortcuts'; readonly kind: Shortcut };

const goal = (kind: ConditionKind): CatalogueEntry => ({ table: 'goals', kind });
const result = (kind: ActionKind): CatalogueEntry => ({ table: 'results', kind });

/** „Najczęstsze”, in corpus order. */
export const COMMON_GOALS: readonly CatalogueEntry[] = (
  [
    'timePassed',
    'seatInArea',
    'tributePaid',
    'groupInArea',
    'groupGone',
    'ruleLastHeld',
    'always',
    'seatDefeated',
    'ruleActive',
    'buildingCount',
    'goodProducible',
    'seatMet',
    'casualtyCount',
    'goodsAmountInArea',
    'stanceIs',
    'inhabitantCount',
  ] as const
).map(goal);

/** As {@link COMMON_GOALS}; the unlock shortcut stands for `discoverHouseType`. */
export const COMMON_RESULTS: readonly CatalogueEntry[] = (
  [
    'switchOnRule',
    'spawnPeople',
    'switchOffRule',
    'showPage',
    'revealArea',
    'addTributeGoods',
    'openTribute',
    'withdrawTribute',
    'setStance',
    'spawnAnimal',
    'sendGroup',
    'setRuleVisible',
    'playSound',
    'playMusic',
    'addGoodsToGroup',
    'removeObject',
    'transferGroup',
    'setWeather',
    'moveCamera',
    'winMatch',
    'loseMatch',
    'discoverHouseType',
    'addGoodsToStock',
  ] as const
).map((kind) => (kind === 'discoverHouseType' ? { table: 'shortcuts', kind: 'unlockHouse' } : result(kind)));

/** What the picker shows beside an entry: its category, the kinds it writes or stands for, the names
 *  the original's script spells those by, which search finds it by too, and its script words. */
interface EntryFacts {
  readonly category: RuleCategory;
  readonly table: 'goals' | 'results';
  readonly kinds: readonly string[];
  readonly originals: readonly string[];
  readonly aliases: readonly string[];
}

/** The goals and results of our own, which no original script spells. */
const OWN_NAMES: ReadonlySet<string> = new Set([...OWN_GOAL_NAMES, ...OWN_RESULT_NAMES]);

/** The names the original's script spells each kind by: none for a kind of our own, two for a kind
 *  that stands for two of the original's the game runs alike. */
function originalsByKind(kinds: Readonly<Record<string, string>>): ReadonlyMap<string, readonly string[]> {
  const names = new Map<string, string[]>();
  for (const [original, kind] of Object.entries(kinds)) {
    if (OWN_NAMES.has(original)) continue;
    names.set(kind, [...(names.get(kind) ?? []), original]);
  }
  return names;
}
const CONDITION_ORIGINALS = originalsByKind(GOAL_KINDS);
const ACTION_ORIGINALS = originalsByKind(RESULT_KINDS);

/** The names the original's script spells a condition or an action of `kind` by. */
export function originalNames(table: 'goals' | 'results', kind: string): readonly string[] {
  return (table === 'goals' ? CONDITION_ORIGINALS : ACTION_ORIGINALS).get(kind) ?? [];
}

type RowFacts = { readonly category: RuleCategory; readonly aliases?: readonly string[] };

export function entryFacts(entry: CatalogueEntry): EntryFacts {
  switch (entry.table) {
    case 'goals': {
      const row: RowFacts = GOAL_ROWS[entry.kind];
      const originals = originalNames('goals', entry.kind);
      return {
        category: row.category,
        table: 'goals',
        kinds: [entry.kind],
        originals,
        aliases: row.aliases ?? [],
      };
    }
    case 'results': {
      const row: RowFacts = RESULT_ROWS[entry.kind];
      const originals = originalNames('results', entry.kind);
      return {
        category: row.category,
        table: 'results',
        kinds: [entry.kind],
        originals,
        aliases: row.aliases ?? [],
      };
    }
    case 'shortcuts': {
      const { first, second } = SHORTCUT_ROWS[entry.kind];
      const rows: readonly RowFacts[] = [RESULT_ROWS[first], RESULT_ROWS[second]];
      const kinds = [...new Set([first, second])];
      return {
        category: RESULT_ROWS[first].category,
        table: 'results',
        kinds,
        originals: kinds.flatMap((kind) => originalNames('results', kind)),
        aliases: rows.flatMap((row) => row.aliases ?? []),
      };
    }
  }
}

/** Every entry the picker lists for conditions or actions, in category order. */
export function catalogueEntries(table: 'goals' | 'results'): readonly CatalogueEntry[] {
  const rows: Readonly<Record<string, { readonly category: RuleCategory }>> =
    table === 'goals' ? GOAL_ROWS : RESULT_ROWS;
  const kinds = Object.keys(rows);
  const order = (kind: string) => RULE_CATEGORIES.indexOf(rows[kind]?.category ?? 'flow');
  const sorted = kinds.sort((a, b) => order(a) - order(b));
  // Every key came from the table of `table`.
  return sorted.map((kind) => ({ table, kind }) as CatalogueEntry);
}

/** One-trait behaviors the picker offers by their trait's name. */
const ONE_TRAIT_PRESETS = ['walksSlowly', 'hiddenFromAnimals', 'ghost', 'uncontrollable'] as const;
/** Behaviours the picker offers by name, from the corpus's most used ones; a one-trait preset is named
 *  by its trait. Each lists its traits in bit order, as the format writes them. */
export const TRAIT_PRESETS: readonly {
  readonly traits: readonly Trait[];
  readonly name: TraitPreset | Trait;
}[] = [
  {
    traits: [
      'needsFrozen',
      'idle',
      'invulnerable',
      'noMessages',
      'uncontrollable',
      'jobLocked',
      'noJobExperience',
      'hiddenFromAnimals',
      'ageless',
    ],
    name: 'guard',
  },
  {
    traits: [
      'needsFrozen',
      'idle',
      'invulnerable',
      'noMessages',
      'uncontrollable',
      'jobLocked',
      'hiddenFromAnimals',
    ],
    name: 'storyCharacter',
  },
  ...ONE_TRAIT_PRESETS.map((name) => ({ traits: [name], name })),
];
/** The presets several traits make up, which have names of their own. */
export type TraitPreset = 'guard' | 'storyCharacter';
/** A person's trait this release names. */
export type Trait = keyof typeof PERSON_TRAITS;
