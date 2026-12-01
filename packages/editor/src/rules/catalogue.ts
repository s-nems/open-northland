import {
  MISSION_REMOVED_VEHICLES,
  MISSION_TELEPORT_HUMANS,
  MISSION_TELEPORT_VEHICLES,
  OWN_GOAL_NAMES,
  OWN_RESULT_NAMES,
} from '@open-northland/data';
import {
  type ActionLine,
  type BuildingTrait,
  type ConditionLine,
  GOAL_KINDS,
  type PERSON_TRAITS,
  RESULT_KINDS,
} from '@open-northland/data/map-format';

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
export const NO_TRAITS: readonly never[] = [];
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

/** The readings a template comes in, and the one that reads a line. */
interface Readings<Line, Names extends readonly string[] = readonly string[]> {
  readonly names: Names;
  pick(line: Line): Names[number];
}

/** Readings whose `pick` can only answer one of `names`. */
function reads<Line, const Names extends readonly string[]>(
  names: Names,
  pick: (line: Line) => Names[number],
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
  /** Left out of the picker: the game does not run it, or another entry stands for it. */
  readonly picker?: 'notRun' | 'twin';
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

const count = (value: number): Figure => ({ kind: 'count', count: value });
/** `spawnPerson` gives one person; its count reads as `spawnPeople`'s. */
export const ONE_PERSON = 1;

/** The tribe beside a seat, a group a line gives what it makes or counts, and a behavior of no trait
 *  hide at rest. */
const NO_GROUP = 'none';
const SPAWN_PARTS = { tribe: SEAT_TRIBE, people: NO_GROUP, behavior: NO_TRAITS } as const;
/** Every corpus `spawnAnimal` line spawns adults. */
const ADULT_ANIMAL = 'adult_animal';
/** `placeObject` size 1 is the corpus's usual one; size 0 clears the point instead. */
const SINGLE_SIZE = 1;
const CLEARING_SIZE = 0;
/** `setWeather` density 0 clears the weather. */
const NO_DENSITY = 0;
/** A marker ring places every marker at step 1. */
const EVERY_MARKER = 1;
/** The info lines' second number is 0 on every corpus line. */
const NO_SECOND = 0;

const SPAWN = ['spawn', 'create'];
const UNLOCK = ['unlock', 'enable', 'allow', 'technology'];
const INFO = ['info', 'message'];

export const GOAL_ROWS = {
  always: { category: 'flow', aliases: ['always'] },
  never: { category: 'flow', aliases: ['never'] },
  timePassed: { category: 'flow', aliases: ['time', 'timer', 'wait', 'delay'] },
  randomTimePassed: {
    category: 'flow',
    aliases: ['random', 'time', 'timer'],
    figures: {
      // The game draws from half the time, rounded down, up to the time.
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

  seatDefeated: { category: 'players', aliases: ['dead', 'defeated', 'eliminated'] },
  stanceIs: { category: 'players', aliases: ['diplomacy', 'alliance', 'enemy'] },
  seatMet: { category: 'players', aliases: ['met', 'seen', 'contact'] },
  seatAttacked: { category: 'players', aliases: ['attack', 'hurt'] },

  inhabitantCount: { category: 'people', counted: 'count', aliases: ['population', 'settlers'] },
  soldierCount: { category: 'people', counted: 'count', aliases: ['army', 'warriors'] },
  personCount: {
    category: 'people',
    counted: 'count',
    optional: { people: 'keep' },
    aliases: ['job', 'count', 'tag'],
  },
  housedCount: { category: 'people', counted: 'count', aliases: ['home', 'house'] },
  workerCount: {
    category: 'people',
    counted: 'count',
    aliases: ['job', 'workplace', 'worker'],
  },
  peopleHaveJob: { category: 'people', aliases: ['job', 'profession'] },
  peopleGone: { category: 'people', aliases: ['died', 'dead', 'kill', 'die'] },
  soldierDeathCount: { category: 'people', counted: 'count', aliases: ['died', 'losses', 'killed'] },
  deathCount: { category: 'people', counted: 'count', aliases: ['died', 'losses', 'killed'] },
  killCount: { category: 'people', counted: 'count', aliases: ['kill', 'killed'] },
  animalsGone: { category: 'people', aliases: ['animal', 'died', 'hunted'] },
  animalCount: {
    category: 'people',
    counted: 'count',
    readings: bySeat('seat', 'wild'),
    aliases: ['animal', 'herd'],
  },
  wildAnimalCount: { category: 'people', counted: 'count', aliases: ['animal', 'wild', 'herd'] },

  seatInArea: { category: 'places', aliases: ['reach', 'enter', 'arrive'] },
  peopleInArea: { category: 'places', aliases: ['reach', 'enter', 'arrive'] },
  peopleNearPeople: { category: 'places', counted: 'range', aliases: ['near', 'meet', 'distance'] },
  seatNearPeople: { category: 'places', counted: 'range', aliases: ['near', 'distance'] },
  peopleNearBuildings: { category: 'places', counted: 'range', aliases: ['near', 'distance', 'house'] },
  soldierCountInArea: { category: 'places', counted: 'count', aliases: ['army', 'warriors'] },
  civilianCountInArea: { category: 'places', counted: 'count', aliases: ['civilians', 'settlers'] },
  animalCountInArea: {
    category: 'places',
    counted: 'count',
    readings: bySeat('seat', 'wild'),
    aliases: ['animal', 'herd'],
  },
  pointRevealed: { category: 'places', aliases: ['explore', 'fog', 'seen', 'reveal'] },
  peopleRevealed: { category: 'places', aliases: ['explore', 'fog', 'seen'] },
  animalsRevealed: { category: 'places', aliases: ['explore', 'fog', 'seen', 'animal'] },
  signpostInArea: { category: 'places', aliases: ['guide', 'signpost'] },
  peopleOnLand: { category: 'places', aliases: ['continent', 'island', 'land'] },

  vehiclesInArea: { category: 'vehicles', aliases: ['vehicle', 'ship', 'reach'] },
  vehiclesRevealed: { category: 'vehicles', aliases: ['vehicle', 'ship', 'explore', 'fog'] },
  vehiclesGone: { category: 'vehicles', aliases: ['vehicle', 'ship', 'destroyed'] },
  vehicleCount: {
    category: 'vehicles',
    counted: 'count',
    optional: { vehicles: NO_GROUP },
    aliases: ['vehicle', 'ship', 'count', 'tag'],
  },
  vehicleCountInArea: { category: 'vehicles', counted: 'count', aliases: ['vehicle', 'ship'] },
  goodsAmountInVehicleGroup: { category: 'vehicles', aliases: ['vehicle', 'cargo', 'ship'] },
  goodsAmountInVehiclesInArea: { category: 'vehicles', aliases: ['vehicle', 'cargo', 'ship'] },
  peopleAboard: { category: 'vehicles', aliases: ['vehicle', 'aboard', 'ship'] },
  vehiclesNearPeople: { category: 'vehicles', counted: 'range', aliases: ['vehicle', 'near', 'distance'] },
  vehiclesNearVehicles: {
    category: 'vehicles',
    counted: 'range',
    aliases: ['vehicle', 'near', 'distance'],
  },
  vehiclesNearBuildings: { category: 'vehicles', counted: 'range', aliases: ['vehicle', 'near', 'house'] },

  buildingCount: { category: 'buildings', optional: { buildings: NO_GROUP }, aliases: ['house', 'build'] },
  buildingCountInArea: { category: 'buildings', aliases: ['house', 'build'] },
  buildingsGone: { category: 'buildings', aliases: ['house', 'destroyed'] },
  buildingsRevealed: { category: 'buildings', aliases: ['house', 'explore', 'fog'] },
  buildingOnLand: { category: 'buildings', aliases: ['house', 'continent', 'island'] },

  tributePaid: { category: 'goods', aliases: ['tribute', 'pay', 'trade'] },
  goodsAmountInArea: { category: 'goods', aliases: ['goods', 'deliver', 'bring'] },
  goodsAmountInBuildingsInArea: { category: 'goods', aliases: ['goods', 'stock'] },
  goodsAmount: { category: 'goods', aliases: ['goods', 'stock'] },
  goodsAmountInBuildingGroup: { category: 'goods', aliases: ['goods', 'stock', 'house'] },
  tradedGoodsAmount: { category: 'goods', counted: 'amount', aliases: ['trade', 'merchant'] },
  goodProducible: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: ['produce', 'technology'] },
  jobDiscovered: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: ['job', 'technology'] },
  chestInArea: { category: 'goods', aliases: ['chest', 'treasure'] },

  objectAtPoint: { category: 'map', aliases: ['landscape', 'object'] },
  constructionSignAtPoint: {
    category: 'map',
    aliases: ['landscape', 'construction'],
    picker: 'notRun',
  },
} as const satisfies { readonly [Op in ConditionKind]: Row<GoalOf<Op>> };

export const RESULT_ROWS = {
  switchOnRule: { category: 'flow', aliases: ['mission', 'activate', 'start'] },
  switchOffRule: { category: 'flow', aliases: ['mission', 'deactivate', 'stop'] },
  switchOffAllRules: { category: 'flow', aliases: ['mission', 'stop', 'end'] },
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
  lockMap: { category: 'ending', aliases: ['campaign', 'lock'], picker: 'notRun' },
  endMapWithFilm: { category: 'ending', aliases: ['video', 'film', 'movie'] },

  setStance: { category: 'players', aliases: ['diplomacy', 'alliance', 'war', 'peace'] },
  setStanceLocked: { category: 'players', readings: byFlag('locked'), aliases: ['diplomacy'] },
  transferEverything: { category: 'players', aliases: ['owner', 'join', 'takeover'] },
  transferEverythingInArea: { category: 'players', aliases: ['owner', 'join', 'takeover'] },
  setSignal: { category: 'players', readings: byFlag('raised'), aliases: ['external', 'flag', 'ai'] },
  stopPeople: { category: 'players', aliases: ['stop', 'halt'] },

  spawnPeople: { category: 'people', optional: SPAWN_PARTS, aliases: [...SPAWN, 'soldiers', 'army'] },
  spawnPerson: {
    category: 'people',
    optional: SPAWN_PARTS,
    figures: { count: () => ({ kind: 'implied', count: ONE_PERSON }) },
    aliases: SPAWN,
    picker: 'twin',
  },
  spawnAnimal: {
    category: 'people',
    optional: { seat: 'wild', animals: NO_GROUP, age: ADULT_ANIMAL, behavior: NO_TRAITS },
    aliases: [...SPAWN, 'animal', 'herd'],
  },
  removePeople: { category: 'people', aliases: ['remove', 'delete'] },
  removeAnimals: { category: 'people', aliases: ['remove', 'animal'] },
  removePeopleInArea: { category: 'people', aliases: ['remove', 'clear'] },
  transferPeople: { category: 'people', aliases: ['owner', 'join'] },
  transferAnimalsInArea: {
    category: 'people',
    readings: reads(['seats', 'fromWild', 'toWild'], (line: ResultOf<'transferAnimalsInArea'>) =>
      line.from === 'wild' ? 'fromWild' : line.to === 'wild' ? 'toWild' : 'seats',
    ),
    aliases: ['animal', 'owner', 'tame'],
  },
  groupPeopleInArea: { category: 'people', aliases: ['tag', 'group'] },
  groupPeopleOfSeat: { category: 'people', aliases: ['tag', 'group'] },
  setPeopleBehavior: { category: 'people', readings: byFlag('active'), aliases: ['behaviour', 'flags'] },
  setSeatPeopleBehavior: { category: 'people', readings: byFlag('active'), aliases: ['behaviour', 'flags'] },
  setPeopleMarked: { category: 'people', readings: byFlag('marked'), aliases: ['marker', 'import'] },
  healPeopleInArea: { category: 'people', aliases: ['heal', 'health'] },
  equipPeople: {
    category: 'people',
    aliases: ['equip', 'gear', 'arm', 'weapon', 'armour', 'armor', 'potion', 'amulet', 'mead'],
  },
  namePerson: { category: 'people', aliases: ['name', 'hero'] },

  sendPeople: { category: 'places', aliases: ['send', 'walk', 'march', 'attack'] },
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
    readings: reads(['area', 'wholeMap'], (line: ResultOf<'revealArea'>) =>
      line.area === 'wholeMap' ? 'wholeMap' : 'area',
    ),
    aliases: ['explore', 'reveal', 'fog'],
  },

  spawnVehicle: {
    category: 'vehicles',
    readings: byFlag('withCaptain'),
    optional: { tribe: SEAT_TRIBE, vehicles: NO_GROUP },
    aliases: [...SPAWN, 'vehicle', 'ship'],
  },
  sendVehicles: { category: 'vehicles', aliases: ['vehicle', 'ship', 'send'] },
  dockVehicles: { category: 'vehicles', aliases: ['vehicle', 'ship', 'dock', 'landing'] },
  embarkPeople: { category: 'vehicles', aliases: ['vehicle', 'ship', 'board', 'embark'] },
  disembarkPeople: { category: 'vehicles', aliases: ['vehicle', 'ship', 'disembark', 'landing'] },
  transferVehicles: { category: 'vehicles', aliases: ['vehicle', 'owner'] },
  removeVehicles: { category: 'vehicles', aliases: ['vehicle', 'remove'] },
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
      line.toVehicles === NO_GROUP ? 'leave' : 'group',
    ),
    aliases: ['vehicle', 'tag', 'group'],
  },
  groupVehiclesInArea: { category: 'vehicles', aliases: ['vehicle', 'tag', 'group'] },
  groupVehiclesOnLand: {
    category: 'vehicles',
    aliases: ['vehicle', 'tag', 'continent'],
  },

  spawnBuilding: {
    category: 'buildings',
    readings: byFlag('built'),
    optional: { buildings: NO_GROUP },
    aliases: [...SPAWN, 'house', 'build'],
  },
  removeBuildings: { category: 'buildings', aliases: ['house', 'remove', 'destroy'] },
  transferBuildings: { category: 'buildings', aliases: ['house', 'owner'] },
  damageBuildingsInArea: {
    category: 'buildings',
    counted: 'hitpoints',
    aliases: ['house', 'damage', 'hp'],
  },
  damageBuildingsInAreaExcept: {
    category: 'buildings',
    counted: 'hitpoints',
    aliases: ['house', 'damage', 'hp'],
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
        const known = line.bit === INDESTRUCTIBLE;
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
  addGoodsToBuildings: { category: 'goods', aliases: ['goods', 'reward', 'give'] },
  addGoodsToStock: { category: 'goods', aliases: ['goods', 'reward', 'give'] },
  addGoodsToVehicles: { category: 'goods', aliases: ['goods', 'cargo', 'vehicle'] },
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
  discoverJob: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'job'] },
  allowJob: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'job', 'ban'] },
  discoverGood: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'good'] },
  allowGood: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'good', 'ban'] },
  dropChest: { category: 'goods', aliases: ['chest', 'treasure', 'reward'] },
  dropChestAnywhere: { category: 'goods', aliases: ['chest', 'treasure', 'reward'] },

  placeObject: {
    category: 'map',
    readings: reads(['place', 'force', 'clear'], (line: ResultOf<'placeObject'>) =>
      line.size === CLEARING_SIZE ? 'clear' : line.force === true ? 'force' : 'place',
    ),
    optional: { size: SINGLE_SIZE },
    aliases: ['object', 'object', 'plate'],
  },
  removeObject: { category: 'map', aliases: ['landscape', 'object', 'remove', 'path'] },
  removeObjectsInArea: { category: 'map', aliases: ['landscape', 'object', 'remove', 'clear'] },
  removeBlockersInArea: { category: 'map', aliases: ['blocker', 'block', 'path'] },
  removeWavesInArea: { category: 'map', aliases: ['effect', 'fx', 'wave'] },
  removeSmokeInArea: { category: 'map', aliases: ['effect', 'fx', 'smoke'] },
  removeFogAndWaterfallsInArea: { category: 'map', aliases: ['effect', 'fx', 'fog', 'waterfall'] },
  removeFireAndSmokeInArea: { category: 'map', aliases: ['effect', 'fx', 'fire', 'smoke'] },
  tintArea: { category: 'map', aliases: ['vertex', 'color', 'colour', 'tint'] },
  tintLandInArea: { category: 'map', aliases: ['vertex', 'color', 'colour', 'tint'] },
  setWeather: {
    category: 'map',
    readings: reads(['rain', 'snow', 'clear'], (line: ResultOf<'setWeather'>) => {
      if (line.density === NO_DENSITY) return 'clear';
      return line.weather === 'snow' ? 'snow' : 'rain';
    }),
    aliases: ['weather', 'rain', 'snow'],
  },

  showPage: { category: 'messages', readings: byFlag('current'), aliases: ['cutscene', 'briefing'] },
  setRuleVisible: {
    category: 'messages',
    readings: byFlag('visible'),
    aliases: ['visible', 'goal', 'objective'],
  },
  playSound: { category: 'messages', aliases: ['sound', 'audio'] },
  moveCamera: { category: 'messages', aliases: ['camera', 'view'] },
  selectPerson: {
    category: 'messages',
    readings: byFlag('followOnly'),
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
  setAreaMagicCircle: {
    category: 'messages',
    readings: byFlag('placed'),
    optional: { step: EVERY_MARKER },
    aliases: ['marker', 'magic', 'circle'],
  },
  setAreaMarkers: {
    category: 'messages',
    readings: byFlag('placed'),
    optional: { step: EVERY_MARKER },
    aliases: ['marker', 'circle'],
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
    readings: bySeat('seat', 'every'),
    optional: { secondNumber: NO_SECOND },
    aliases: [...INFO, 'counter', 'goods'],
  },
  showInfoBuildingCountInArea: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { secondNumber: NO_SECOND },
    aliases: [...INFO, 'counter', 'house'],
  },
  showInfoPersonCountInArea: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { secondNumber: NO_SECOND },
    aliases: [...INFO, 'counter'],
  },
  showInfoSoldierCountInArea: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { secondNumber: NO_SECOND },
    aliases: [...INFO, 'counter', 'army'],
  },
  showInfoAnimalCountInArea: {
    category: 'messages',
    readings: bySeat('seat', 'every'),
    optional: { secondNumber: NO_SECOND },
    aliases: [...INFO, 'counter', 'animal'],
  },
} as const satisfies { readonly [Op in ActionKind]: Row<ResultOf<Op>> };

/** Sentences that stand for two lines the editor writes together:
 *  `first`, then `second` with the same attitude or names, read from the fields of the first. A
 *  shortcut `onByDefault` is what a picker entry of its first line writes. */
export const SHORTCUT_ROWS = {
  /** A toward B, then B toward A, on by default. */
  bothWays: { first: 'setStance', second: 'setStance', onByDefault: true },
  unlockHouse: { first: 'allowHouseType', second: 'discoverHouseType', onByDefault: false },
  unlockJob: { first: 'allowJob', second: 'discoverJob', onByDefault: false },
  unlockGood: { first: 'allowGood', second: 'discoverGood', onByDefault: false },
} as const satisfies Readonly<
  Record<string, { readonly first: ActionKind; readonly second: ActionKind; readonly onByDefault: boolean }>
>;
export type Shortcut = keyof typeof SHORTCUT_ROWS;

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
    'peopleInArea',
    'peopleGone',
    'ruleLastHeld',
    'always',
    'seatDefeated',
    'ruleActive',
    'buildingCount',
    'goodProducible',
    'seatMet',
    'deathCount',
    'goodsAmountInArea',
    'stanceIs',
    'inhabitantCount',
  ] as const
).map(goal);

/** As {@link COMMON_GOALS}; `spawnPeople` stands for `spawnPerson` (one person is „1 ×”, the line the entry
 *  writes), and the unlock shortcut for `discoverHouseType`. */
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
    'sendPeople',
    'setRuleVisible',
    'playSound',
    'addGoodsToBuildings',
    'removeObject',
    'transferPeople',
    'setWeather',
    'moveCamera',
    'winMatch',
    'loseMatch',
    'discoverHouseType',
    'addGoodsToStock',
  ] as const
).map((kind) => (kind === 'discoverHouseType' ? { table: 'shortcuts', kind: 'unlockHouse' } : result(kind)));

/** The entry that stands in the picker for each kind left out as its twin. */
const TWIN_ENTRIES: Readonly<Partial<Record<ActionKind, ActionKind>>> = {
  spawnPerson: 'spawnPeople',
};

/** What the picker shows beside an entry: its category, the kinds it writes or stands for, the names
 *  the original's script spells those by, which search finds it by too, and its script words. */
export interface EntryFacts {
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

/** `kinds` with the kinds each stands for as their twin. */
function withTwins(kinds: readonly ActionKind[]): readonly ActionKind[] {
  const twins = (Object.keys(TWIN_ENTRIES) as ActionKind[]).filter((twin) => {
    const entry = TWIN_ENTRIES[twin];
    return entry !== undefined && kinds.includes(entry);
  });
  return [...new Set([...kinds, ...twins])];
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
      const kinds = withTwins([entry.kind]);
      const originals = kinds.flatMap((kind) => originalNames('results', kind));
      return { category: row.category, table: 'results', kinds, originals, aliases: row.aliases ?? [] };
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

/** Whether the game runs lines of `kind` of `table`; a line of the two it does not run keeps its place
 *  with a note that the game ignores it. */
export function runsInGame(table: 'goals' | 'results', kind: ConditionKind | ActionKind): boolean {
  const rows: Readonly<Record<string, { readonly category: RuleCategory; readonly picker?: string }>> =
    table === 'goals' ? GOAL_ROWS : RESULT_ROWS;
  return rows[kind]?.picker !== 'notRun';
}

/** How many lines of `table` the game does not run; the picker leaves them out and says so. */
export function notRunCount(table: 'goals' | 'results'): number {
  const rows: Readonly<Record<string, { readonly category: RuleCategory; readonly picker?: string }>> =
    table === 'goals' ? GOAL_ROWS : RESULT_ROWS;
  return Object.values(rows).filter((row) => row.picker === 'notRun').length;
}

const offered = (row: { readonly picker?: string }) => row.picker === undefined;

/** Every entry the picker lists for conditions or actions, in category order. */
export function catalogueEntries(table: 'goals' | 'results'): readonly CatalogueEntry[] {
  const rows: Readonly<Record<string, { readonly category: RuleCategory; readonly picker?: string }>> =
    table === 'goals' ? GOAL_ROWS : RESULT_ROWS;
  const kinds = Object.keys(rows).filter((kind) => {
    const row = rows[kind];
    return row !== undefined && offered(row);
  });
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
