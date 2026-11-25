import {
  MISSION_REMOVED_VEHICLES,
  MISSION_TELEPORT_HUMANS,
  MISSION_TELEPORT_VEHICLES,
} from '@open-northland/data';
import type { TypedGoal, TypedResult } from '@open-northland/data/map-format';

// Editor design values: the categories, the common lists (basis: corpus use, RULES.md section 2), the
// script words search matches and the trait presets (basis: corpus masks) are the editor's choices.

/** The picker's groups, in RULES.md section 2 order. */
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

export type GoalOp = TypedGoal['op'];
export type ResultOp = TypedResult['op'];
type GoalOf<Op extends GoalOp> = Extract<TypedGoal, { readonly op: Op }>;
type ResultOf<Op extends ResultOp> = Extract<TypedResult, { readonly op: Op }>;
type FieldOf<Line> = Exclude<keyof Line, 'op'> & string;

/** An optional part beside a seat hides while it names that seat's own tribe. */
export const SEAT_TRIBE: unique symbol = Symbol('seat tribe');
/** The value at which an optional part hides. */
export type Neutral = string | number | typeof SEAT_TRIBE;

/** A number a template names that no field holds: a time worked out from field `field`, or a count of
 *  the game's. */
export type Figure =
  | { readonly kind: 'time'; readonly field: string; readonly seconds: number | null }
  | { readonly kind: 'count'; readonly count: number };

/** The readings a template comes in, and the one that reads a line. */
interface Readings<Line> {
  readonly names: readonly string[];
  pick(line: Line): string;
}

interface Row<Line> {
  readonly category: RuleCategory;
  /** Script words a veteran searches by, beside the original name. */
  readonly aliases?: readonly string[];
  /** The field whose number picks the template's plural form. */
  readonly counted?: FieldOf<Line>;
  /** Fields the sentence shows only while they hold another value than their neutral one. */
  readonly optional?: { readonly [F in FieldOf<Line>]?: Neutral };
  readonly readings?: Readings<Line>;
  readonly figures?: { readonly [name: string]: (line: Line) => Figure };
  /** Fields shown counted from one, as the game names them. */
  readonly fromOne?: readonly FieldOf<Line>[];
  /** Masks shown as a number, since none of their bits is named. */
  readonly plainMasks?: readonly FieldOf<Line>[];
  /** Left out of the picker: the game does not run it, or another entry stands for it. */
  readonly picker?: 'notRun' | 'twin';
}

const ON_OFF = ['on', 'off'] as const;

/** On or off by a boolean field; an unfilled one reads on. */
function byFlag<const Field extends string>(field: Field) {
  return {
    names: ON_OFF,
    pick: (line: { readonly [F in Field]: boolean | null }) => (line[field] === false ? 'off' : 'on'),
  } as const;
}

/** A seat field that may hold one named form of script player 20. */
function bySeat<const Field extends string, const Form extends string>(field: Field, form: Form) {
  return {
    names: ['seat', form],
    pick: (line: { readonly [F in Field]: number | string | null }) => (line[field] === form ? form : 'seat'),
  } as const;
}

const count = (value: number): Figure => ({ kind: 'count', count: value });

/** The tribe beside a seat, a group a line creates or counts into, and a behaviour mask hide at rest. */
const UNTAGGED = 'untagged';
const NO_BEHAVIOUR = 0;
const SPAWN_PARTS = { tribe: SEAT_TRIBE, people: UNTAGGED, behaviour: NO_BEHAVIOUR } as const;
/** Every corpus `SetAnimal` line spawns adults. */
const ADULT_ANIMAL_JOB = 'adult_animal';
/** `SetLandscape` size 1 is the corpus's usual one; size 0 clears the point instead. */
const SINGLE_SIZE = 1;
const CLEARING_SIZE = 0;
/** A marker ring places every marker at step 1. */
const EVERY_MARKER = 1;
/** The info lines' second number is 0 on every corpus line. */
const NO_SECOND = 0;
/** The only house behaviour bit with a known effect: the house cannot be destroyed. */
const INDESTRUCTIBLE_BIT = 0;

const SPAWN = ['spawn', 'create'];
const UNLOCK = ['unlock', 'enable', 'allow', 'technology'];
const INFO = ['info', 'message'];

export const GOAL_ROWS = {
  True: { category: 'flow', aliases: ['always'] },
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
  BuildHumans: { category: 'people', optional: { people: 'keep' }, aliases: ['job', 'count', 'tag'] },
  HumansWithHome: { category: 'people', counted: 'amount', aliases: ['home', 'house'] },
  HumanAttachedToWorkHouse: { category: 'people', aliases: ['job', 'workplace', 'worker'] },
  CheckHumanJob: { category: 'people', aliases: ['job', 'profession'] },
  HumansDied: { category: 'people', aliases: ['died', 'dead', 'kill', 'die'] },
  SoldiersDied: { category: 'people', counted: 'amount', aliases: ['died', 'losses', 'killed'] },
  NumberOfHumansDied: { category: 'people', counted: 'amount', aliases: ['died', 'losses', 'killed'] },
  NumberOfHumansKilled: { category: 'people', counted: 'amount', aliases: ['kill', 'killed'] },
  AnimalsDied: { category: 'people', aliases: ['animal', 'died', 'hunted'] },
  NumberOfAnimals: { category: 'people', readings: bySeat('player', 'wild'), aliases: ['animal', 'herd'] },
  CheckNumberOfWildAnimals: { category: 'people', aliases: ['animal', 'wild', 'herd'] },

  FindPosByPlayersMapMoveable: { category: 'places', aliases: ['reach', 'enter', 'arrive'] },
  FindPosByHumans: { category: 'places', aliases: ['reach', 'enter', 'arrive'] },
  FindHumansByHumans: { category: 'places', counted: 'range', aliases: ['near', 'meet', 'distance'] },
  FindHumansByPlayersMM: { category: 'places', counted: 'range', aliases: ['near', 'distance'] },
  FindHousesByHumans: { category: 'places', counted: 'range', aliases: ['near', 'distance', 'house'] },
  NumberOfSoldiersNearPos: { category: 'places', counted: 'amount', aliases: ['army', 'warriors'] },
  NumberOfCivilainsNearPos: { category: 'places', counted: 'amount', aliases: ['civilians', 'settlers'] },
  NumberOfAnimalsInArea: {
    category: 'places',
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
    optional: { vehicles: UNTAGGED },
    aliases: ['vehicle', 'ship', 'count', 'tag'],
  },
  NumberOfVehiclesInArea: { category: 'vehicles', aliases: ['vehicle', 'ship'] },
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

  BuildHouses: { category: 'buildings', optional: { buildings: UNTAGGED }, aliases: ['house', 'build'] },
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
    readings: {
      names: ['subMap', 'separate'],
      pick: (line) => (typeof line.map === 'object' && line.map !== null ? 'separate' : 'subMap'),
    },
    aliases: ['submission', 'sub-mission'],
  },
  EndSubMission: { category: 'ending', aliases: ['submission', 'sub-mission', 'return'] },
  AllowMap: { category: 'ending', aliases: ['campaign', 'unlock'] },
  CloseMap: { category: 'ending', aliases: ['campaign', 'lock'], picker: 'notRun' },
  'Mission quit and play video': { category: 'ending', aliases: ['video', 'film', 'movie'] },

  SetDiplomacy: { category: 'players', aliases: ['diplomacy', 'alliance', 'war', 'peace'] },
  SetDiplomacyNotChangeableFlag: { category: 'players', readings: byFlag('flag'), aliases: ['diplomacy'] },
  ChangePlayerPlayerId: { category: 'players', aliases: ['owner', 'join', 'takeover'] },
  ChangePlayerIdInArea: { category: 'players', aliases: ['owner', 'join', 'takeover'] },
  SetExternalFlag: { category: 'players', readings: byFlag('flag'), aliases: ['external', 'flag', 'ai'] },
  StopHumanByPlayerId: { category: 'players', aliases: ['stop', 'halt'] },

  SetHumanX: { category: 'people', optional: SPAWN_PARTS, aliases: [...SPAWN, 'soldiers', 'army'] },
  SetHuman: { category: 'people', optional: SPAWN_PARTS, aliases: SPAWN, picker: 'twin' },
  SetAnimal: {
    category: 'people',
    optional: { player: 'wild', animals: UNTAGGED, job: ADULT_ANIMAL_JOB, behaviour: NO_BEHAVIOUR },
    plainMasks: ['behaviour'],
    aliases: [...SPAWN, 'animal', 'herd'],
  },
  RemoveHumans: { category: 'people', aliases: ['remove', 'delete'] },
  RemoveAnimals: { category: 'people', aliases: ['remove', 'animal'] },
  RemoveHumansNearPos: { category: 'people', aliases: ['remove', 'clear'] },
  ChangeHumanPlayerId: { category: 'people', aliases: ['owner', 'join'] },
  ChangeAnimalPlayerIdInArea: {
    category: 'people',
    readings: {
      names: ['seats', 'fromWild', 'toWild'],
      pick: (line) =>
        line.player === 'wild' ? 'fromWild' : line.otherPlayer === 'wild' ? 'toWild' : 'seats',
    },
    aliases: ['animal', 'owner', 'tame'],
  },
  ChangeMissionIdOfHumanInRange: { category: 'people', aliases: ['tag', 'group'] },
  ChangeHumanObjectIdInArea: { category: 'people', aliases: ['tag', 'group'], picker: 'twin' },
  ChangeMissionIdOfPlayer: { category: 'people', aliases: ['tag', 'group'] },
  SetHumanBehaviourFlag: { category: 'people', readings: byFlag('flag'), aliases: ['behaviour', 'flags'] },
  SetPlayerBehaviourFlag: { category: 'people', readings: byFlag('flag'), aliases: ['behaviour', 'flags'] },
  SetImportHumanFlag: { category: 'people', readings: byFlag('flag'), aliases: ['marker', 'import'] },
  HealHumansInArea: { category: 'people', aliases: ['heal', 'health'] },
  SetHumanName: { category: 'people', aliases: ['name', 'hero'] },

  SendHuman: { category: 'places', aliases: ['send', 'walk', 'march', 'attack'] },
  MoveHuman: {
    category: 'places',
    figures: { most: () => count(MISSION_TELEPORT_HUMANS) },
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
    readings: {
      names: ['area', 'wholeMap'],
      pick: (line) => (line.area === 'wholeMap' ? 'wholeMap' : 'area'),
    },
    aliases: ['explore', 'reveal', 'fog'],
  },

  SetVehicle: {
    category: 'vehicles',
    readings: byFlag('withCaptain'),
    optional: { tribe: SEAT_TRIBE, vehicles: UNTAGGED },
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
    readings: byFlag('flag'),
    figures: { most: () => count(MISSION_REMOVED_VEHICLES) },
    aliases: ['vehicle', 'remove'],
  },
  ChangeMissionIdOfVehicles: {
    category: 'vehicles',
    readings: {
      names: ['group', 'leave'],
      pick: (line) => (line.toVehicles === UNTAGGED ? 'leave' : 'group'),
    },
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
    optional: { buildings: UNTAGGED },
    aliases: [...SPAWN, 'house', 'build'],
  },
  RemoveHouses: { category: 'buildings', aliases: ['house', 'remove', 'destroy'] },
  ChangeHousesPlayerId: { category: 'buildings', aliases: ['house', 'owner'] },
  RemoveHPsOfHousesInArea: { category: 'buildings', counted: 'amount', aliases: ['house', 'damage', 'hp'] },
  RemoveHPsOfHousesInAreaX: { category: 'buildings', counted: 'amount', aliases: ['house', 'damage', 'hp'] },
  SetHouseExtensionLevel: {
    category: 'buildings',
    fromOne: ['level'],
    aliases: ['house', 'upgrade', 'level'],
  },
  SetHouseBehaviourFlag: {
    category: 'buildings',
    readings: {
      names: ['shielded', 'exposed', 'otherOn', 'otherOff'],
      pick: (line) => {
        const known = line.bit === INDESTRUCTIBLE_BIT;
        if (line.flag === false) return known ? 'exposed' : 'otherOff';
        return known ? 'shielded' : 'otherOn';
      },
    },
    aliases: ['house', 'indestructible', 'flag'],
  },
  SetHouseOverlayState: { category: 'buildings', readings: byFlag('flag'), aliases: ['house', 'overlay'] },
  SetHouseBuildForbiddenArea: {
    category: 'buildings',
    readings: byFlag('flag'),
    aliases: ['build', 'forbid'],
  },
  '1 Open/0 CloseWallGate': { category: 'buildings', readings: byFlag('open'), aliases: ['gate', 'wall'] },

  CreateTribute: { category: 'goods', aliases: ['tribute', 'trade', 'price'] },
  AddTributeGoods: { category: 'goods', aliases: ['tribute', 'trade', 'price'] },
  ClearTribute: { category: 'goods', aliases: ['tribute', 'trade'] },
  AddGoodsToHouses: { category: 'goods', aliases: ['goods', 'reward', 'give'] },
  AddGoodsToAnyStock: { category: 'goods', aliases: ['goods', 'reward', 'give'] },
  AddGoodsToVehicle: { category: 'goods', aliases: ['goods', 'cargo', 'vehicle'] },
  AddGoodsToMapArea: { category: 'goods', readings: byFlag('flag'), aliases: ['goods', 'drop', 'give'] },
  RemoveGoodsFromMapArea: { category: 'goods', readings: byFlag('flag'), aliases: ['goods', 'take'] },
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
    readings: {
      names: ['place', 'force', 'clear'],
      pick: (line) => (line.level === CLEARING_SIZE ? 'clear' : line.force === true ? 'force' : 'place'),
    },
    optional: { level: SINGLE_SIZE },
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
    readings: {
      names: ['rain', 'snow', 'clear'],
      pick: (line) => (line.density === 0 ? 'clear' : line.snow === true ? 'snow' : 'rain'),
    },
    aliases: ['weather', 'rain', 'snow'],
  },

  PlayCutscene: { category: 'messages', readings: byFlag('replay'), aliases: ['cutscene', 'briefing'] },
  SetVisible: { category: 'messages', readings: byFlag('flag'), aliases: ['visible', 'goal', 'objective'] },
  PlaySound: { category: 'messages', aliases: ['sound', 'audio'] },
  SetCameraPosition: { category: 'messages', aliases: ['camera', 'view'] },
  SelectHuman: { category: 'messages', readings: byFlag('flag'), aliases: ['camera', 'select', 'follow'] },
  StartEarthQuake: { category: 'messages', aliases: ['earthquake', 'quake', 'shake'] },
  SetGuiMarker: { category: 'messages', aliases: ['marker', 'gui'] },
  SetMapAreaMarkerMagic: {
    category: 'messages',
    readings: byFlag('flag'),
    optional: { step: EVERY_MARKER },
    aliases: ['marker', 'magic', 'circle'],
  },
  SetMapAreaMarker: {
    category: 'messages',
    readings: byFlag('flag'),
    optional: { step: EVERY_MARKER },
    aliases: ['marker', 'circle'],
  },
  SetImportLandscapeMarker: { category: 'messages', readings: byFlag('flag'), aliases: ['marker', 'import'] },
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

/** Sentences that stand for two lines the editor writes together (RULES.md section 4 "Shortcuts"):
 *  `first`, then `second` with the same attitude or names, read from the fields of the first. */
export const SHORTCUT_ROWS = {
  /** A toward B, then B toward A. */
  bothWays: { first: 'SetDiplomacy', second: 'SetDiplomacy' },
  unlockHouse: { first: 'AllowHouse', second: 'EnableHouse' },
  unlockJob: { first: 'AllowJob', second: 'EnableJob' },
  unlockGood: { first: 'AllowGood', second: 'EnableGood' },
} as const satisfies Readonly<Record<string, { readonly first: ResultOp; readonly second: ResultOp }>>;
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

/** As {@link COMMON_GOALS}; `SetHumanX` stands for `SetHuman` (one person is „1 ×”), and the unlock
 *  shortcut for `EnableHouse`. */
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

/** The named human behaviour bits of MISSIONS.md "Human behaviour flags", by bit index. */
export const TRAIT_BITS = [
  [0, 'noNeeds'],
  [1, 'idle'],
  [2, 'passive'],
  [3, 'invulnerable'],
  [4, 'quiet'],
  [5, 'noOrders'],
  [6, 'fixedJob'],
  [7, 'marked'],
  [8, 'roams'],
  [9, 'slow'],
  [11, 'noExperience'],
  [12, 'lastingShoes'],
  [13, 'aggressive'],
  [14, 'ghost'],
  [15, 'contained'],
  [16, 'defensiveMonster'],
  [17, 'fast'],
  [18, 'ageless'],
  [19, 'heroGlow'],
] as const;
export type Trait = (typeof TRAIT_BITS)[number][1];

/** Masks the picker offers by name, from the corpus's most used ones (RULES.md section 4). */
export const TRAIT_PRESETS = [
  { mask: 272507, name: 'guard' },
  { mask: 8315, name: 'storyCharacter' },
  { mask: 512, name: 'slow' },
  { mask: 8192, name: 'aggressive' },
  { mask: 16384, name: 'ghost' },
  { mask: 32, name: 'noOrders' },
] as const;
export type TraitPreset = (typeof TRAIT_PRESETS)[number]['name'];

/** A chest's reward categories in mask bit order, from bit 0 (MISSIONS.md, results 51 and 100). */
export const CHEST_KINDS = [
  'soldiers',
  'tower',
  'catapult',
  'goods',
  'buildings',
  'empty',
  'potions',
  'amulets',
  'wolves',
  'armour',
  'lions',
] as const;
export type ChestKind = (typeof CHEST_KINDS)[number];
