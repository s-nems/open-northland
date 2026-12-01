import {
  HOUSE_BEHAVIOUR,
  MISSION_BEHAVIOUR,
  MISSION_REMOVED_VEHICLES,
  MISSION_TELEPORT_HUMANS,
  MISSION_TELEPORT_VEHICLES,
} from '@open-northland/data';
import {
  GOAL_OPCODES,
  type GoalLine,
  RESULT_OPCODES,
  type ResultLine,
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

export type GoalOp = GoalLine['op'];
export type ResultOp = ResultLine['op'];
type GoalOf<Op extends GoalOp> = Extract<GoalLine, { readonly op: Op }>;
type ResultOf<Op extends ResultOp> = Extract<ResultLine, { readonly op: Op }>;
type FieldOf<Line> = Exclude<keyof Line, 'op'> & string;

/** An optional part beside a seat hides while it names that seat's own tribe. */
export const SEAT_TRIBE: unique symbol = Symbol('seat tribe');
/** The value at which an optional part hides. */
export type Neutral = string | number | typeof SEAT_TRIBE;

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
  /** Masks of an animal's own bits (`ANIMAL_FLAG`) rather than a human's. */
  readonly animalMasks?: readonly FieldOf<Line>[];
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
/** `SetHuman` gives one person; its count reads as `SetHumanX`'s. */
export const ONE_PERSON = 1;

/** The tribe beside a seat, a group a line gives what it makes or counts, and a behaviour mask hide at
 *  rest. */
const NO_GROUP = 'none';
const NO_BEHAVIOUR = 0;
const SPAWN_PARTS = { tribe: SEAT_TRIBE, people: NO_GROUP, behaviour: NO_BEHAVIOUR } as const;
/** Every corpus `SetAnimal` line spawns adults. */
const ADULT_ANIMAL = 'adult_animal';
/** `SetLandscape` size 1 is the corpus's usual one; size 0 clears the point instead. */
const SINGLE_SIZE = 1;
const CLEARING_SIZE = 0;
/** `SetWeather` density 0 clears the weather. */
const NO_DENSITY = 0;
/** A marker ring places every marker at step 1. */
const EVERY_MARKER = 1;
/** The info lines' second number is 0 on every corpus line. */
const NO_SECOND = 0;

const SPAWN = ['spawn', 'create'];
const UNLOCK = ['unlock', 'enable', 'allow', 'technology'];
const INFO = ['info', 'message'];

export const GOAL_ROWS = {
  True: { category: 'flow', aliases: ['always'] },
  False: { category: 'flow', aliases: ['never'] },
  TimeGone: { category: 'flow', aliases: ['time', 'timer', 'wait', 'delay'] },
  RandomTimeGone: {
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
  IfMissionIsActive: { category: 'flow', aliases: ['mission', 'active'] },
  IsMissionDone: { category: 'flow', aliases: ['mission', 'done'] },
  CheckMission: { category: 'flow', aliases: ['mission', 'check'] },

  PlayerDied: { category: 'players', aliases: ['dead', 'defeated', 'eliminated'] },
  DiplomacyState: { category: 'players', aliases: ['diplomacy', 'alliance', 'enemy'] },
  PlayerSeen: { category: 'players', aliases: ['met', 'seen', 'contact'] },
  PlayerAttackedByPlayer: { category: 'players', aliases: ['attack', 'hurt'] },

  Population: { category: 'people', counted: 'amount', aliases: ['population', 'settlers'] },
  NumberOfSoldiers: { category: 'people', counted: 'amount', aliases: ['army', 'warriors'] },
  BuildHumans: {
    category: 'people',
    counted: 'amount',
    optional: { people: 'keep' },
    aliases: ['job', 'count', 'tag'],
  },
  HumansWithHome: { category: 'people', counted: 'amount', aliases: ['home', 'house'] },
  HumanAttachedToWorkHouse: {
    category: 'people',
    counted: 'amount',
    aliases: ['job', 'workplace', 'worker'],
  },
  CheckHumanJob: { category: 'people', aliases: ['job', 'profession'] },
  HumansDied: { category: 'people', aliases: ['died', 'dead', 'kill', 'die'] },
  SoldiersDied: { category: 'people', counted: 'amount', aliases: ['died', 'losses', 'killed'] },
  NumberOfHumansDied: { category: 'people', counted: 'amount', aliases: ['died', 'losses', 'killed'] },
  NumberOfHumansKilled: { category: 'people', counted: 'amount', aliases: ['kill', 'killed'] },
  AnimalsDied: { category: 'people', aliases: ['animal', 'died', 'hunted'] },
  NumberOfAnimals: {
    category: 'people',
    counted: 'amount',
    readings: bySeat('player', 'wild'),
    aliases: ['animal', 'herd'],
  },
  CheckNumberOfWildAnimals: { category: 'people', counted: 'amount', aliases: ['animal', 'wild', 'herd'] },

  FindPosByPlayersMapMoveable: { category: 'places', aliases: ['reach', 'enter', 'arrive'] },
  FindPosByHumans: { category: 'places', aliases: ['reach', 'enter', 'arrive'] },
  FindHumansByHumans: { category: 'places', counted: 'range', aliases: ['near', 'meet', 'distance'] },
  FindHumansByPlayersMM: { category: 'places', counted: 'range', aliases: ['near', 'distance'] },
  FindHousesByHumans: { category: 'places', counted: 'range', aliases: ['near', 'distance', 'house'] },
  NumberOfSoldiersNearPos: { category: 'places', counted: 'amount', aliases: ['army', 'warriors'] },
  NumberOfCivilainsNearPos: { category: 'places', counted: 'amount', aliases: ['civilians', 'settlers'] },
  NumberOfAnimalsInArea: {
    category: 'places',
    counted: 'amount',
    readings: bySeat('player', 'wild'),
    aliases: ['animal', 'herd'],
  },
  FindPos: { category: 'places', aliases: ['explore', 'fog', 'seen', 'reveal'] },
  FindHumans: { category: 'places', aliases: ['explore', 'fog', 'seen'] },
  FindAnimals: { category: 'places', aliases: ['explore', 'fog', 'seen', 'animal'] },
  DetectGuide: { category: 'places', aliases: ['guide', 'signpost'] },
  HumanIsOnContinent: { category: 'places', aliases: ['continent', 'island', 'land'] },

  FindPosByVehicles: { category: 'vehicles', aliases: ['vehicle', 'ship', 'reach'] },
  FindVehicles: { category: 'vehicles', aliases: ['vehicle', 'ship', 'explore', 'fog'] },
  VehiclesDied: { category: 'vehicles', aliases: ['vehicle', 'ship', 'destroyed'] },
  BuildVehicles: {
    category: 'vehicles',
    counted: 'amount',
    optional: { vehicles: NO_GROUP },
    aliases: ['vehicle', 'ship', 'count', 'tag'],
  },
  NumberOfVehiclesInArea: { category: 'vehicles', counted: 'amount', aliases: ['vehicle', 'ship'] },
  GoodsInVehicles: { category: 'vehicles', aliases: ['vehicle', 'cargo', 'ship'] },
  NumberOfGoodsInVehiclesInArea: { category: 'vehicles', aliases: ['vehicle', 'cargo', 'ship'] },
  IsHumanInVehicle: { category: 'vehicles', aliases: ['vehicle', 'aboard', 'ship'] },
  FindHumansByVehicles: { category: 'vehicles', counted: 'range', aliases: ['vehicle', 'near', 'distance'] },
  FindVehiclesByVehicles: {
    category: 'vehicles',
    counted: 'range',
    aliases: ['vehicle', 'near', 'distance'],
  },
  FindHousesByVehicles: { category: 'vehicles', counted: 'range', aliases: ['vehicle', 'near', 'house'] },

  BuildHouses: { category: 'buildings', optional: { buildings: NO_GROUP }, aliases: ['house', 'build'] },
  NumberOfHousesInArea: { category: 'buildings', aliases: ['house', 'build'] },
  HousesDied: { category: 'buildings', aliases: ['house', 'destroyed'] },
  FindHouses: { category: 'buildings', aliases: ['house', 'explore', 'fog'] },
  BuildHouseOnContinent: { category: 'buildings', aliases: ['house', 'continent', 'island'] },

  PayTribute: { category: 'goods', aliases: ['tribute', 'pay', 'trade'] },
  NumberOfGoodsInArea: { category: 'goods', aliases: ['goods', 'deliver', 'bring'] },
  NumberOfGoodsInHousesInArea: { category: 'goods', aliases: ['goods', 'stock'] },
  GoodsGlobal: { category: 'goods', aliases: ['goods', 'stock'] },
  GoodsInHouses: { category: 'goods', aliases: ['goods', 'stock', 'house'] },
  NumberOfGoodsTraded: { category: 'goods', counted: 'amount', aliases: ['trade', 'merchant'] },
  GoodProduceable: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: ['produce', 'technology'] },
  JobEnabled: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: ['job', 'technology'] },
  ChestNearPos: { category: 'goods', aliases: ['chest', 'treasure'] },

  IsAnyLandscapeOnPoint: { category: 'map', aliases: ['landscape', 'object'] },
  IsLandscapePlayer10ConstructionSignOnPoint: {
    category: 'map',
    aliases: ['landscape', 'construction'],
    picker: 'notRun',
  },
} as const satisfies { readonly [Op in GoalOp]: Row<GoalOf<Op>> };

export const RESULT_ROWS = {
  ActivateMission: { category: 'flow', aliases: ['mission', 'activate', 'start'] },
  DeactivateMission: { category: 'flow', aliases: ['mission', 'deactivate', 'stop'] },
  DisableAll: { category: 'flow', aliases: ['mission', 'stop', 'end'] },
  None: { category: 'flow', aliases: ['nothing', 'empty'] },

  MissionWon: { category: 'ending', aliases: ['win', 'victory'] },
  MissionFailed: { category: 'ending', aliases: ['lose', 'defeat', 'fail'] },
  Exit: { category: 'ending', aliases: ['exit', 'quit', 'end'] },
  StartSubMission: {
    category: 'ending',
    readings: reads(['subMap', 'separate'], (line: ResultOf<'StartSubMission'>) =>
      typeof line.map === 'object' && line.map !== null ? 'separate' : 'subMap',
    ),
    aliases: ['submission', 'sub-mission'],
  },
  EndSubMission: { category: 'ending', aliases: ['submission', 'sub-mission', 'return'] },
  AllowMap: { category: 'ending', aliases: ['campaign', 'unlock'] },
  CloseMap: { category: 'ending', aliases: ['campaign', 'lock'], picker: 'notRun' },
  PlayVideoAndQuit: { category: 'ending', aliases: ['video', 'film', 'movie'] },

  SetDiplomacy: { category: 'players', aliases: ['diplomacy', 'alliance', 'war', 'peace'] },
  SetDiplomacyNotChangeableFlag: { category: 'players', readings: byFlag('locked'), aliases: ['diplomacy'] },
  ChangePlayerPlayerId: { category: 'players', aliases: ['owner', 'join', 'takeover'] },
  ChangePlayerIdInArea: { category: 'players', aliases: ['owner', 'join', 'takeover'] },
  SetExternalFlag: { category: 'players', readings: byFlag('raised'), aliases: ['external', 'flag', 'ai'] },
  StopHumanByPlayerId: { category: 'players', aliases: ['stop', 'halt'] },

  SetHumanX: { category: 'people', optional: SPAWN_PARTS, aliases: [...SPAWN, 'soldiers', 'army'] },
  SetHuman: {
    category: 'people',
    optional: SPAWN_PARTS,
    figures: { count: () => ({ kind: 'implied', count: ONE_PERSON }) },
    aliases: SPAWN,
    picker: 'twin',
  },
  SetAnimal: {
    category: 'people',
    optional: { player: 'wild', animals: NO_GROUP, age: ADULT_ANIMAL, behaviour: NO_BEHAVIOUR },
    animalMasks: ['behaviour'],
    aliases: [...SPAWN, 'animal', 'herd'],
  },
  RemoveHumans: { category: 'people', aliases: ['remove', 'delete'] },
  RemoveAnimals: { category: 'people', aliases: ['remove', 'animal'] },
  RemoveHumansNearPos: { category: 'people', aliases: ['remove', 'clear'] },
  ChangeHumanPlayerId: { category: 'people', aliases: ['owner', 'join'] },
  ChangeAnimalPlayerIdInArea: {
    category: 'people',
    readings: reads(['seats', 'fromWild', 'toWild'], (line: ResultOf<'ChangeAnimalPlayerIdInArea'>) =>
      line.player === 'wild' ? 'fromWild' : line.otherPlayer === 'wild' ? 'toWild' : 'seats',
    ),
    aliases: ['animal', 'owner', 'tame'],
  },
  ChangeMissionIdOfHumanInRange: { category: 'people', aliases: ['tag', 'group'] },
  ChangeHumanObjectIdInArea: { category: 'people', aliases: ['tag', 'group'], picker: 'twin' },
  ChangeMissionIdOfPlayer: { category: 'people', aliases: ['tag', 'group'] },
  SetHumanBehaviourFlag: { category: 'people', readings: byFlag('on'), aliases: ['behaviour', 'flags'] },
  SetPlayerBehaviourFlag: { category: 'people', readings: byFlag('on'), aliases: ['behaviour', 'flags'] },
  SetImportHumanFlag: { category: 'people', readings: byFlag('on'), aliases: ['marker', 'import'] },
  HealHumansInArea: { category: 'people', aliases: ['heal', 'health'] },
  EquipHumans: {
    category: 'people',
    aliases: ['equip', 'gear', 'arm', 'weapon', 'armour', 'armor', 'potion', 'amulet', 'mead'],
  },
  SetHumanName: { category: 'people', aliases: ['name', 'hero'] },

  SendHuman: { category: 'places', aliases: ['send', 'walk', 'march', 'attack'] },
  MoveHuman: {
    category: 'places',
    figures: { most: () => count(MISSION_TELEPORT_HUMANS) },
    counted: 'most',
    aliases: ['teleport', 'move'],
  },
  MoveUnitsInArea: {
    category: 'places',
    figures: {
      mostPeople: () => count(MISSION_TELEPORT_HUMANS),
      mostVehicles: () => count(MISSION_TELEPORT_VEHICLES),
    },
    aliases: ['teleport', 'move'],
  },
  ExploreArea: {
    category: 'places',
    readings: reads(['area', 'wholeMap'], (line: ResultOf<'ExploreArea'>) =>
      line.area === 'wholeMap' ? 'wholeMap' : 'area',
    ),
    aliases: ['explore', 'reveal', 'fog'],
  },

  SetVehicle: {
    category: 'vehicles',
    readings: byFlag('withCaptain'),
    optional: { tribe: SEAT_TRIBE, vehicles: NO_GROUP },
    aliases: [...SPAWN, 'vehicle', 'ship'],
  },
  SendVehicle: { category: 'vehicles', aliases: ['vehicle', 'ship', 'send'] },
  DockVehicle: { category: 'vehicles', aliases: ['vehicle', 'ship', 'dock', 'landing'] },
  AttachHumanToVehicle: { category: 'vehicles', aliases: ['vehicle', 'ship', 'board', 'embark'] },
  DetachHumanFromVehicle: { category: 'vehicles', aliases: ['vehicle', 'ship', 'disembark', 'landing'] },
  ChangeVehiclesPlayerId: { category: 'vehicles', aliases: ['vehicle', 'owner'] },
  RemoveVehicles: { category: 'vehicles', aliases: ['vehicle', 'remove'] },
  RemoveVehiclesWithMissionId: {
    category: 'vehicles',
    readings: byFlag('withCrew'),
    figures: { most: () => count(MISSION_REMOVED_VEHICLES) },
    counted: 'most',
    aliases: ['vehicle', 'remove'],
  },
  ChangeMissionIdOfVehicles: {
    category: 'vehicles',
    readings: reads(['group', 'leave'], (line: ResultOf<'ChangeMissionIdOfVehicles'>) =>
      line.toVehicles === NO_GROUP ? 'leave' : 'group',
    ),
    aliases: ['vehicle', 'tag', 'group'],
  },
  ChangeMissionIdOfVehiclesInRange: { category: 'vehicles', aliases: ['vehicle', 'tag', 'group'] },
  ChangeMissionIdOfPlayersVehiclesOnContinent: {
    category: 'vehicles',
    aliases: ['vehicle', 'tag', 'continent'],
  },

  SetHouse: {
    category: 'buildings',
    readings: byFlag('built'),
    optional: { buildings: NO_GROUP },
    aliases: [...SPAWN, 'house', 'build'],
  },
  RemoveHouses: { category: 'buildings', aliases: ['house', 'remove', 'destroy'] },
  ChangeHousesPlayerId: { category: 'buildings', aliases: ['house', 'owner'] },
  RemoveHPsOfHousesInArea: {
    category: 'buildings',
    counted: 'hitpoints',
    aliases: ['house', 'damage', 'hp'],
  },
  RemoveHPsOfHousesInAreaX: {
    category: 'buildings',
    counted: 'hitpoints',
    aliases: ['house', 'damage', 'hp'],
  },
  SetHouseExtensionLevel: {
    category: 'buildings',
    fromOne: ['level'],
    aliases: ['house', 'upgrade', 'level'],
  },
  SetHouseBehaviourFlag: {
    category: 'buildings',
    readings: reads(
      ['shielded', 'exposed', 'otherOn', 'otherOff'],
      (line: ResultOf<'SetHouseBehaviourFlag'>) => {
        const known = line.bit !== null && 1 << line.bit === HOUSE_BEHAVIOUR.INDESTRUCTIBLE;
        if (line.on === false) return known ? 'exposed' : 'otherOff';
        return known ? 'shielded' : 'otherOn';
      },
    ),
    aliases: ['house', 'indestructible', 'flag'],
  },
  SetHouseOverlayState: { category: 'buildings', readings: byFlag('on'), aliases: ['house', 'overlay'] },
  SetHouseBuildForbiddenArea: {
    category: 'buildings',
    readings: byFlag('forbidden'),
    aliases: ['build', 'forbid'],
  },
  SetWallGate: { category: 'buildings', readings: byFlag('open'), aliases: ['gate', 'wall'] },

  CreateTribute: { category: 'goods', aliases: ['tribute', 'trade', 'price'] },
  AddTributeGoods: { category: 'goods', aliases: ['tribute', 'trade', 'price'] },
  ClearTribute: { category: 'goods', aliases: ['tribute', 'trade'] },
  AddGoodsToHouses: { category: 'goods', aliases: ['goods', 'reward', 'give'] },
  AddGoodsToAnyStock: { category: 'goods', aliases: ['goods', 'reward', 'give'] },
  AddGoodsToVehicle: { category: 'goods', aliases: ['goods', 'cargo', 'vehicle'] },
  AddGoodsToMapArea: {
    category: 'goods',
    readings: byFlag('housesFirst'),
    aliases: ['goods', 'drop', 'give'],
  },
  RemoveGoodsFromMapArea: {
    category: 'goods',
    readings: byFlag('housesFirst'),
    aliases: ['goods', 'take'],
  },
  EnableHouse: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'house'] },
  AllowHouse: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'house', 'ban'] },
  EnableJob: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'job'] },
  AllowJob: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'job', 'ban'] },
  EnableGood: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'good'] },
  AllowGood: { category: 'goods', optional: { tribe: SEAT_TRIBE }, aliases: [...UNLOCK, 'good', 'ban'] },
  SetRandomChestOnPosition: { category: 'goods', aliases: ['chest', 'treasure', 'reward'] },
  SetRandomChestOnRandomPos: { category: 'goods', aliases: ['chest', 'treasure', 'reward'] },

  SetLandscape: {
    category: 'map',
    readings: reads(['place', 'force', 'clear'], (line: ResultOf<'SetLandscape'>) =>
      line.size === CLEARING_SIZE ? 'clear' : line.force === true ? 'force' : 'place',
    ),
    optional: { size: SINGLE_SIZE },
    aliases: ['landscape', 'object', 'plate'],
  },
  RemoveLandscape: { category: 'map', aliases: ['landscape', 'object', 'remove', 'path'] },
  RemoveLandscapesInArea: { category: 'map', aliases: ['landscape', 'object', 'remove', 'clear'] },
  RemoveBlockerLandscapeInArea: { category: 'map', aliases: ['blocker', 'block', 'path'] },
  RemoveFXWaveLandscapeInArea: { category: 'map', aliases: ['effect', 'fx', 'wave'] },
  RemoveFXSmokeLandscapeInArea: { category: 'map', aliases: ['effect', 'fx', 'smoke'] },
  RemoveFX1LandscapeInArea: { category: 'map', aliases: ['effect', 'fx', 'fog', 'waterfall'] },
  RemoveFX2LandscapeInArea: { category: 'map', aliases: ['effect', 'fx', 'fire', 'smoke'] },
  SetVertexColor: { category: 'map', aliases: ['vertex', 'color', 'colour', 'tint'] },
  SetVertexColorOnLand: { category: 'map', aliases: ['vertex', 'color', 'colour', 'tint'] },
  SetWeather: {
    category: 'map',
    readings: reads(['rain', 'snow', 'clear'], (line: ResultOf<'SetWeather'>) => {
      if (line.density === NO_DENSITY) return 'clear';
      return line.snow === true ? 'snow' : 'rain';
    }),
    aliases: ['weather', 'rain', 'snow'],
  },

  PlayCutscene: { category: 'messages', readings: byFlag('replay'), aliases: ['cutscene', 'briefing'] },
  SetVisible: {
    category: 'messages',
    readings: byFlag('visible'),
    aliases: ['visible', 'goal', 'objective'],
  },
  PlaySound: { category: 'messages', aliases: ['sound', 'audio'] },
  SetCameraPosition: { category: 'messages', aliases: ['camera', 'view'] },
  SelectHuman: {
    category: 'messages',
    readings: byFlag('followOnly'),
    aliases: ['camera', 'select', 'follow'],
  },
  StartEarthQuake: { category: 'messages', aliases: ['earthquake', 'quake', 'shake'] },
  SetGuiMarker: {
    category: 'messages',
    readings: reads(['place', 'clear'], (line: ResultOf<'SetGuiMarker'>) =>
      line.point === 'clear' ? 'clear' : 'place',
    ),
    aliases: ['marker', 'gui'],
  },
  SetMapAreaMarkerMagic: {
    category: 'messages',
    readings: byFlag('place'),
    optional: { step: EVERY_MARKER },
    aliases: ['marker', 'magic', 'circle'],
  },
  SetMapAreaMarker: {
    category: 'messages',
    readings: byFlag('place'),
    optional: { step: EVERY_MARKER },
    aliases: ['marker', 'circle'],
  },
  SetImportLandscapeMarker: {
    category: 'messages',
    readings: byFlag('place'),
    aliases: ['marker', 'import'],
  },
  InfoShowString: { category: 'messages', readings: bySeat('player', 'every'), aliases: INFO },
  InfoClear: { category: 'messages', readings: bySeat('player', 'every'), aliases: INFO },
  InfoCountGoodsInArea: {
    category: 'messages',
    readings: bySeat('player', 'every'),
    optional: { second: NO_SECOND },
    aliases: [...INFO, 'counter', 'goods'],
  },
  InfoCountHousesInArea: {
    category: 'messages',
    readings: bySeat('player', 'every'),
    optional: { second: NO_SECOND },
    aliases: [...INFO, 'counter', 'house'],
  },
  InfoCountHumenInArea: {
    category: 'messages',
    readings: bySeat('player', 'every'),
    optional: { second: NO_SECOND },
    aliases: [...INFO, 'counter'],
  },
  InfoCountSoldiersInArea: {
    category: 'messages',
    readings: bySeat('player', 'every'),
    optional: { second: NO_SECOND },
    aliases: [...INFO, 'counter', 'army'],
  },
  InfoCountAnimalsInArea: {
    category: 'messages',
    readings: bySeat('player', 'every'),
    optional: { second: NO_SECOND },
    aliases: [...INFO, 'counter', 'animal'],
  },
} as const satisfies { readonly [Op in ResultOp]: Row<ResultOf<Op>> };

/** Sentences that stand for two lines the editor writes together:
 *  `first`, then `second` with the same attitude or names, read from the fields of the first. A
 *  shortcut `onByDefault` is what a picker entry of its first line writes. */
export const SHORTCUT_ROWS = {
  /** A toward B, then B toward A, on by default. */
  bothWays: { first: 'SetDiplomacy', second: 'SetDiplomacy', onByDefault: true },
  unlockHouse: { first: 'AllowHouse', second: 'EnableHouse', onByDefault: false },
  unlockJob: { first: 'AllowJob', second: 'EnableJob', onByDefault: false },
  unlockGood: { first: 'AllowGood', second: 'EnableGood', onByDefault: false },
} as const satisfies Readonly<
  Record<string, { readonly first: ResultOp; readonly second: ResultOp; readonly onByDefault: boolean }>
>;
export type Shortcut = keyof typeof SHORTCUT_ROWS;

/** One entry of the picker. */
export type CatalogueEntry =
  | { readonly table: 'goals'; readonly op: GoalOp }
  | { readonly table: 'results'; readonly op: ResultOp }
  | { readonly table: 'shortcuts'; readonly op: Shortcut };

const goal = (op: GoalOp): CatalogueEntry => ({ table: 'goals', op });
const result = (op: ResultOp): CatalogueEntry => ({ table: 'results', op });

/** „Najczęstsze”, in corpus order. */
export const COMMON_GOALS: readonly CatalogueEntry[] = (
  [
    'TimeGone',
    'FindPosByPlayersMapMoveable',
    'PayTribute',
    'FindPosByHumans',
    'HumansDied',
    'IsMissionDone',
    'True',
    'PlayerDied',
    'IfMissionIsActive',
    'BuildHouses',
    'GoodProduceable',
    'PlayerSeen',
    'NumberOfHumansDied',
    'NumberOfGoodsInArea',
    'DiplomacyState',
    'Population',
  ] as const
).map(goal);

/** As {@link COMMON_GOALS}; `SetHumanX` stands for `SetHuman` (one person is „1 ×”, the line the entry
 *  writes), and the unlock shortcut for `EnableHouse`. */
export const COMMON_RESULTS: readonly CatalogueEntry[] = (
  [
    'ActivateMission',
    'SetHumanX',
    'DeactivateMission',
    'PlayCutscene',
    'ExploreArea',
    'AddTributeGoods',
    'CreateTribute',
    'ClearTribute',
    'SetDiplomacy',
    'SetAnimal',
    'SendHuman',
    'SetVisible',
    'PlaySound',
    'AddGoodsToHouses',
    'RemoveLandscape',
    'ChangeHumanPlayerId',
    'SetWeather',
    'SetCameraPosition',
    'MissionWon',
    'MissionFailed',
    'EnableHouse',
    'AddGoodsToAnyStock',
  ] as const
).map((op) => (op === 'EnableHouse' ? { table: 'shortcuts', op: 'unlockHouse' } : result(op)));

/** What the picker shows beside an entry: its category, the names of the kinds it writes, each
 *  followed by the name the original's script spells it by where that is another, and the script
 *  words search finds it by. */
export interface EntryFacts {
  readonly category: RuleCategory;
  readonly table: 'goals' | 'results';
  readonly names: readonly string[];
  readonly aliases: readonly string[];
}

type RowFacts = { readonly category: RuleCategory; readonly aliases?: readonly string[] };

export function entryFacts(entry: CatalogueEntry): EntryFacts {
  switch (entry.table) {
    case 'goals':
    case 'results': {
      const row: RowFacts = entry.table === 'goals' ? GOAL_ROWS[entry.op] : RESULT_ROWS[entry.op];
      const opcode = entry.table === 'goals' ? GOAL_OPCODES[entry.op] : RESULT_OPCODES[entry.op];
      const names = [...new Set([entry.op, opcode])];
      return { category: row.category, table: entry.table, names, aliases: row.aliases ?? [] };
    }
    case 'shortcuts': {
      const { first, second } = SHORTCUT_ROWS[entry.op];
      const rows: readonly RowFacts[] = [RESULT_ROWS[first], RESULT_ROWS[second]];
      return {
        category: RESULT_ROWS[first].category,
        table: 'results',
        names: [...new Set([first, RESULT_OPCODES[first], second, RESULT_OPCODES[second]])],
        aliases: rows.flatMap((row) => row.aliases ?? []),
      };
    }
  }
}

/** Whether the game runs lines of `op` of `table`; a line of the two it does not run keeps its place
 *  with a note that the game ignores it. */
export function runsInGame(table: 'goals' | 'results', op: GoalOp | ResultOp): boolean {
  const rows: Readonly<Record<string, { readonly category: RuleCategory; readonly picker?: string }>> =
    table === 'goals' ? GOAL_ROWS : RESULT_ROWS;
  return rows[op]?.picker !== 'notRun';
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
  const ops = Object.keys(rows).filter((op) => {
    const row = rows[op];
    return row !== undefined && offered(row);
  });
  const order = (op: string) => RULE_CATEGORIES.indexOf(rows[op]?.category ?? 'flow');
  const sorted = ops.sort((a, b) => order(a) - order(b));
  // Every key came from the table of `table`.
  return sorted.map((op) => ({ table, op }) as CatalogueEntry);
}

/** One-bit masks the picker offers by their trait's name. */
const ONE_TRAIT_PRESETS = ['WALKS_SLOWLY', 'HIDDEN_FROM_ANIMALS', 'GHOST', 'NOT_CONTROLLABLE'] as const;

/** Masks the picker offers by name, from the corpus's most used ones; a one-bit
 *  preset is named by its trait. */
export const TRAIT_PRESETS: readonly { readonly mask: number; readonly name: TraitPreset | Trait }[] = [
  { mask: 272507, name: 'guard' },
  { mask: 8315, name: 'storyCharacter' },
  ...ONE_TRAIT_PRESETS.map((name) => ({ mask: MISSION_BEHAVIOUR[name], name })),
];
/** The presets several traits make up, which have names of their own. */
export type TraitPreset = 'guard' | 'storyCharacter';
export type Trait = keyof typeof MISSION_BEHAVIOUR;
