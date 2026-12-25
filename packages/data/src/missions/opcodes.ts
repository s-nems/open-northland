import type { PersonStage } from '../catalog/person-identities.js';
import type { MapMusic } from '../schema/maps/meta.js';
import type {
  CounterComparison,
  CounterOperation,
  HealthComparison,
  MissionArgs,
  MissionNameRef,
  MissionParamKind,
  MissionPoint,
} from './params.js';
import type { UiControl } from './ui-controls.js';

/** One opcode: its name, then its parameter kinds in the order the original reads them. */
export type OpcodeRow = readonly [name: string, ...params: readonly MissionParamKind[]];

/**
 * The goal table, indexed as the original indexes it. Names and parameter kinds are a reading of the
 * original cross-checked against the goal reference shipped in the installation's `Tools/` folder,
 * which names the same 63 goals and gives every one an example of the same arity.
 * `docs/formats/MISSIONS.md` records what each goal tests.
 */
export const MISSION_GOALS = [
  ['True'],
  ['BuildVehicles', 'player', 'vehicleTypeName', 'amount', 'vehicleId'],
  ['BuildHumans', 'player', 'jobName', 'amount', 'humanId'],
  ['BuildHouses', 'player', 'houseTypeName', 'amount', 'objectId'],
  ['GoodsInVehicles', 'vehicleId', 'goodName', 'amount'],
  ['GoodsInHouses', 'objectId', 'goodName', 'amount'],
  ['GoodsGlobal', 'player', 'goodName', 'amount'],
  ['FindPos', 'player', 'point'],
  ['FindHumans', 'player', 'humanId'],
  ['FindVehicles', 'player', 'vehicleId'],
  ['FindHouses', 'player', 'objectId'],
  ['FindPosByHumans', 'humanId', 'point', 'range'],
  ['FindPosByVehicles', 'vehicleId', 'point', 'range'],
  ['FindHumansByHumans', 'humanId', 'otherHumanId', 'range'],
  ['FindHumansByVehicles', 'vehicleId', 'humanId', 'range'],
  ['FindVehiclesByVehicles', 'vehicleId', 'otherVehicleId', 'range'],
  ['FindHousesByHumans', 'humanId', 'objectId', 'range'],
  ['FindHousesByVehicles', 'vehicleId', 'objectId', 'range'],
  ['HumansDied', 'humanId'],
  ['VehiclesDied', 'vehicleId'],
  ['HousesDied', 'objectId'],
  ['PlayerDied', 'player'],
  ['FindPosByPlayersMapMoveable', 'player', 'point', 'range'],
  ['BuildHouseOnContinent', 'player', 'point', 'houseTypeName'],
  ['DiplomacyState', 'player', 'otherPlayer', 'diplomacyName'],
  ['HumansWithHome', 'player', 'amount'],
  ['NumberOfSoldiers', 'player', 'amount'],
  ['DetectGuide', 'player', 'point', 'range'],
  ['TimeGone', 'seconds'],
  ['CheckMission', 'missionIndex'],
  ['PayTribute', 'tributeSlot'],
  ['Population', 'player', 'amount'],
  ['PlayerSeen', 'player', 'otherPlayer'],
  ['IsHumanInVehicle', 'humanId', 'vehicleId'],
  ['FindHumansByPlayersMM', 'humanId', 'player', 'range'],
  ['SoldiersDied', 'player', 'amount'],
  ['AnimalsDied', 'objectId'],
  ['PlayerAttackedByPlayer', 'otherPlayer', 'player'],
  ['JobEnabled', 'player', 'tribeName', 'jobName'],
  ['GoodProduceable', 'player', 'tribeName', 'goodName'],
  ['NumberOfHumansDied', 'player', 'amount'],
  ['FindAnimals', 'player', 'objectId'],
  ['NumberOfGoodsTraded', 'player', 'otherPlayer', 'amount'],
  ['HumanAttachedToWorkHouse', 'player', 'jobName', 'amount'],
  ['CheckNumberOfWildAnimals', 'tribeName', 'amount'],
  ['RandomTimeGone', 'seconds'],
  ['IfMissionIsActive', 'missionIndex'],
  ['NumberOfAnimals', 'player', 'tribeName', 'amount'],
  ['NumberOfHumansKilled', 'player', 'amount'],
  ['HumanIsOnContinent', 'humanId', 'point'],
  ['IsMissionDone', 'missionIndex'],
  ['NumberOfSoldiersNearPos', 'player', 'point', 'range', 'amount'],
  ['NumberOfCivilainsNearPos', 'player', 'point', 'range', 'amount'],
  ['ChestNearPos', 'point', 'range'],
  ['NumberOfGoodsInArea', 'player', 'goodName', 'amount', 'point', 'range'],
  ['NumberOfHousesInArea', 'player', 'houseTypeName', 'amount', 'point', 'range'],
  ['NumberOfGoodsInHousesInArea', 'player', 'goodName', 'amount', 'point', 'range'],
  ['NumberOfVehiclesInArea', 'player', 'vehicleTypeName', 'amount', 'point', 'range'],
  ['NumberOfAnimalsInArea', 'player', 'tribeName', 'amount', 'point', 'range'],
  ['CheckHumanJob', 'humanId', 'jobName'],
  ['NumberOfGoodsInVehiclesInArea', 'player', 'vehicleTypeName', 'goodName', 'amount', 'point', 'range'],
  ['IsAnyLandscapeOnPoint', 'point'],
  ['IsLandscapePlayer10ConstructionSignOnPoint', 'point'],
] as const satisfies readonly OpcodeRow[];

/**
 * The result table, same conventions. The reference lists 102 of the 103 and matches every arity;
 * `SetMapAreaMarker` (101) is absent there and no map uses it. Two names carry the original's own
 * spelling, spaces included.
 */
export const MISSION_RESULTS = [
  ['None'],
  ['SetHuman', 'player', 'tribeName', 'jobName', 'point', 'humanId', 'behaviourFlags'],
  ['SetVehicle', 'player', 'tribeName', 'vehicleTypeName', 'point', 'vehicleId', 'captainFlag'],
  ['SetHouse', 'player', 'houseName', 'level', 'builtFlag', 'point', 'objectId'],
  ['SetLandscape', 'point', 'landscapeName', 'level', 'flag'],
  ['RemoveHumans', 'humanId'],
  ['RemoveVehicles', 'vehicleId'],
  ['RemoveHouses', 'objectId'],
  ['RemoveLandscape', 'point'],
  ['PlayCutscene', 'cutsceneId', 'replayFlag'],
  ['ActivateMission', 'missionIndex'],
  ['DeactivateMission', 'missionIndex'],
  ['MissionWon', 'player'],
  ['MissionFailed', 'player'],
  ['AllowMap', 'campaignId', 'mapId'],
  ['CloseMap', 'campaignId', 'mapId'],
  ['ExploreArea', 'player', 'point', 'range'],
  ['Exit'],
  ['SetExternalFlag', 'player', 'externalFlag', 'flag'],
  ['SetDiplomacy', 'player', 'otherPlayer', 'diplomacyName'],
  ['SetVisible', 'missionIndex', 'flag'],
  ['ChangeHumanPlayerId', 'humanId', 'player'],
  ['ChangePlayerPlayerId', 'player', 'otherPlayer'],
  ['SendHuman', 'humanId', 'point'],
  ['SendVehicle', 'vehicleId', 'point'],
  ['DockVehicle', 'vehicleId', 'point'],
  ['PlaySound', 'soundId', 'point'],
  ['CreateTribute', 'tributeSlot', 'player', 'otherPlayer', 'stringId'],
  ['AddTributeGoods', 'tributeSlot', 'goodName', 'amount'],
  ['AllowJob', 'player', 'tribeName', 'jobName'],
  ['AllowHouse', 'player', 'tribeName', 'houseTypeName'],
  ['AddGoodsToHouses', 'objectId', 'goodName', 'amount'],
  ['StartSubMission', 'campaignId', 'mapId'],
  ['EndSubMission'],
  ['ChangeVehiclesPlayerId', 'vehicleId', 'player'],
  ['ChangeHousesPlayerId', 'objectId', 'player'],
  ['SetImportHumanFlag', 'humanId', 'flag'],
  ['EnableJob', 'player', 'tribeName', 'jobName'],
  ['EnableHouse', 'player', 'tribeName', 'houseTypeName'],
  ['DisableAll'],
  ['AddGoodsToVehicle', 'vehicleId', 'goodName', 'amount'],
  ['AddGoodsToAnyStock', 'player', 'goodName', 'amount'],
  ['AllowGood', 'player', 'tribeName', 'goodName'],
  ['EnableGood', 'player', 'tribeName', 'goodName'],
  ['ChangePlayerIdInArea', 'player', 'otherPlayer', 'point', 'range'],
  ['SetDiplomacyNotChangeableFlag', 'player', 'otherPlayer', 'flag'],
  ['RemoveFXWaveLandscapeInArea', 'point', 'range'],
  ['1 Open/0 CloseWallGate', 'player', 'point', 'flag'],
  ['Mission quit and play video', 'amount'],
  ['SetPlayerBehaviourFlag', 'player', 'amount', 'flag'],
  ['SetHumanBehaviourFlag', 'humanId', 'amount', 'flag'],
  ['SetRandomChestOnRandomPos', 'amount'],
  ['RemoveHumansNearPos', 'point', 'range'],
  ['StopHumanByPlayerId', 'player'],
  ['SetAnimal', 'player', 'tribeName', 'jobName', 'point', 'objectId', 'behaviourFlags'],
  ['RemoveAnimals', 'objectId'],
  ['ChangeHumanObjectIdInArea', 'player', 'point', 'range', 'humanId'],
  ['HealHumansInArea', 'point', 'range'],
  ['ClearTribute', 'tributeSlot'],
  ['SetGuiMarker', 'objectId', 'point'],
  ['SetHumanName', 'humanId', 'stringId'],
  ['SetWeather', 'point', 'range', 'flag', 'amount'],
  ['StartEarthQuake', 'seconds'],
  ['SelectHuman', 'humanId', 'flag'],
  ['AddGoodsToMapArea', 'goodName', 'amount', 'point', 'range', 'flag', 'player'],
  ['RemoveGoodsFromMapArea', 'goodName', 'amount', 'point', 'range', 'flag', 'player'],
  ['ChangeMissionIdOfHumanInRange', 'player', 'humanId', 'point', 'range'],
  ['ChangeMissionIdOfPlayer', 'player', 'humanId'],
  ['SetVertexColor', 'point', 'range', 'amount'],
  ['RemoveLandscapesInArea', 'point', 'range'],
  ['MoveUnitsInArea', 'player', 'point', 'range', 'index', 'extra'],
  ['SetHouseExtensionLevel', 'objectId', 'amount'],
  ['InfoClear', 'player', 'index'],
  ['InfoShowString', 'player', 'index', 'stringId'],
  ['InfoCountGoodsInArea', 'player', 'index', 'stringId', 'goodName', 'point', 'range', 'extra'],
  ['InfoCountHousesInArea', 'player', 'index', 'stringId', 'houseTypeName', 'point', 'range', 'extra'],
  ['InfoCountHumenInArea', 'player', 'index', 'stringId', 'point', 'range', 'extra'],
  ['InfoCountSoldiersInArea', 'player', 'index', 'stringId', 'point', 'range', 'extra'],
  ['InfoCountAnimalsInArea', 'player', 'index', 'stringId', 'tribeName', 'point', 'range', 'extra'],
  ['RemoveFXSmokeLandscapeInArea', 'point', 'range'],
  ['ChangeAnimalPlayerIdInArea', 'player', 'tribeName', 'point', 'range', 'amount', 'otherPlayer'],
  ['RemoveHPsOfHousesInArea', 'player', 'point', 'range', 'amount'],
  ['RemoveBlockerLandscapeInArea', 'point', 'range'],
  ['RemoveFX1LandscapeInArea', 'point', 'range'],
  ['RemoveFX2LandscapeInArea', 'point', 'range'],
  ['SetCameraPosition', 'point'],
  ['SetHumanX', 'player', 'tribeName', 'jobName', 'point', 'humanId', 'behaviourFlags', 'amount'],
  ['RemoveHPsOfHousesInAreaX', 'player', 'point', 'range', 'amount', 'objectId'],
  ['SetHouseOverlayState', 'objectId', 'extra', 'flag'],
  ['AttachHumanToVehicle', 'humanId', 'vehicleId'],
  ['DetachHumanFromVehicle', 'humanId'],
  ['SetHouseBuildForbiddenArea', 'point', 'range', 'flag'],
  ['MoveHuman', 'humanId', 'point'],
  ['SetHouseBehaviourFlag', 'objectId', 'index', 'flag'],
  ['ChangeMissionIdOfVehiclesInRange', 'player', 'vehicleId', 'point', 'range'],
  ['RemoveVehiclesWithMissionId', 'vehicleId', 'flag'],
  ['SetImportLandscapeMarker', 'point', 'flag'],
  ['SetVertexColorOnLand', 'point', 'range', 'amount'],
  ['ChangeMissionIdOfPlayersVehiclesOnContinent', 'player', 'point', 'vehicleId'],
  ['ChangeMissionIdOfVehicles', 'vehicleId', 'index'],
  ['SetRandomChestOnPosition', 'amount', 'point'],
  ['SetMapAreaMarker', 'point', 'range', 'flag', 'index'],
  ['SetMapAreaMarkerMagic', 'point', 'range', 'flag', 'index'],
] as const satisfies readonly OpcodeRow[];

/**
 * The results of the original's table the game does not run, so the map format has no kind for them
 * and a converted line of one is left out. `CloseMap` locks a campaign map, which this game does not
 * keep.
 */
export const RESULTS_NOT_RUN = ['CloseMap'] as const satisfies readonly NameOf<typeof MISSION_RESULTS>[];
export type ResultNotRun = (typeof RESULTS_NOT_RUN)[number];

/**
 * Goals and results of our own, which the original's tables lack and no original script line holds.
 * Each is named by its fields alone: no positional row, so one can take any parameter. A map made in
 * the editor holds them; the importer writes `False` for a condition the original never meets.
 * `docs/formats/MISSIONS.md` "Lines of our own" says what each does.
 */
export interface OwnGoalArgs {
  /** Never met: the counterpart of `True`. */
  readonly False: object;
  /** Counter `counter`, by its place in the script's counters, compared with `value`. */
  readonly CounterIs: {
    readonly counter: number;
    readonly comparison: CounterComparison;
    readonly value: number;
  };
  /** Met at a judging with a chance of `chancePct` in a hundred. */
  readonly Chance: { readonly chancePct: number };
  /** Some living member of the group has at most `healthPct` percent of its full hit points, or with
   *  `comparison` less than that. */
  readonly HumansHealthAtMost: { readonly humanId: number } & HealthShare;
  readonly VehiclesHealthAtMost: { readonly vehicleId: number } & HealthShare;
  readonly HousesHealthAtMost: { readonly objectId: number } & HealthShare;
  /** Some living member of group `humanId` carries `good` in a slot of his equipment, or with `every`
   *  each living member does. */
  readonly HumansCarryEquipment: {
    readonly humanId: number;
    readonly good: MissionNameRef;
    readonly every?: true;
  };
  /** `player` owns no standing building whose type can raise defence mode. */
  readonly DefenceDied: { readonly player: number };
  /** Some building of `otherPlayer` stands on a point the own sight of `player` has reached. */
  readonly PlayerHouseSeen: { readonly player: number; readonly otherPlayer: number };
  /** A human or vehicle of `player` stands within `range` of a building of `otherPlayer`. */
  readonly FindHousesByPlayersMM: {
    readonly player: number;
    readonly otherPlayer: number;
    readonly range: number;
  };
  /** Met only in the judging `player`'s press of button `button`, by its place in the script's
   *  buttons, calls for. */
  readonly ButtonPressed: { readonly button: number; readonly player: number };
  /** Met only in the judging `player`'s pick of answer `answer` to question `question`, both by their
   *  place in the script's lists, calls for. */
  readonly QuestionAnswered: { readonly question: number; readonly answer: number; readonly player: number };
}

/** The share of full hit points a health goal compares with; without `comparison` it holds at the share
 *  too, as the goal did before it had one. */
interface HealthShare {
  readonly healthPct: number;
  readonly comparison?: Exclude<HealthComparison, 'atMost'>;
}

/** A hit point amount of a line of ours: points, or with `percent` that share of each target's full
 *  hit points. */
interface InPercent {
  readonly percent?: true;
}
export interface OwnResultArgs {
  /** Give group `humanId` a fresh `good`; with `sharePct` each member draws whether he gets it, with that
   *  chance. */
  readonly EquipHumans: {
    readonly humanId: number;
    readonly good: MissionNameRef;
    readonly sharePct?: number;
  };
  readonly SetHumansHitpoints: { readonly humanId: number; readonly hitpoints: number };
  readonly SetHumansScale: { readonly humanId: number; readonly scalePct: number };
  /** Whether the blows and shots of the members of group `humanId` chill what they hit. */
  readonly SetHumansFrostBlows: { readonly humanId: number; readonly active: boolean };
  readonly SetHumansFightExperience: { readonly humanId: number; readonly fightPoints: number };
  /** Turn every living, adult person of group `humanId` into an animal or, with `monster`, a monster
   *  of species `tribe`; the same entity stays, owned and selected, with the person waiting in its
   *  new body. */
  readonly TurnHumansIntoAnimals: {
    readonly humanId: number;
    readonly tribe: MissionNameRef;
    readonly monster?: boolean;
  };
  /** Return every living member of animal group `objectId` that is a person in animal form to its own
   *  body; ordinary animals are left alone. */
  readonly TurnAnimalsIntoHumans: { readonly objectId: number };
  readonly SetCounter: { readonly counter: number; readonly value: number };
  /** Without `operation` the amount is added, as the line did before it had one. */
  readonly AddToCounter: {
    readonly counter: number;
    readonly amount: number;
    readonly operation?: Exclude<CounterOperation, 'add'>;
  };
  /** Place `place`, by its index in the script's places, stands where the group stands from now on. */
  readonly MovePlace: {
    readonly place: number;
    readonly group: number;
    readonly groupKind: MissionGroupKindName;
  };
  /** An info line whose first `%d` prints counter `counter`, its second `extra`. */
  readonly ShowInfoCounter: {
    readonly player: number;
    readonly index: number;
    readonly stringId: number;
    readonly counter: number;
    readonly extra: number;
  };
  /** Switches on `count` missions drawn among `missionIndexes`, each at most once. */
  readonly ActivateRandomMissions: { readonly missionIndexes: readonly number[]; readonly count: number };
  /** Runs mission `missionIndex`'s results now, in its place, without judging its goals or switching it. */
  readonly RunMissionResults: { readonly missionIndex: number };
  /** An info line whose `%t` prints the time left of `seconds` from when the result ran. */
  readonly ShowInfoCountdown: {
    readonly player: number;
    readonly index: number;
    readonly stringId: number;
    readonly seconds: number;
  };
  /** A centre-screen notice for `player`: a title and an optional second line. */
  readonly ShowNotice: {
    readonly player: number;
    readonly titleStringId: number;
    readonly detailStringId?: number;
  };
  readonly DamageHumansInArea: {
    readonly player: number;
    readonly point: MissionPoint;
    readonly range: number;
    readonly amount: number;
  } & InPercent;
  /** Send every wild animal with id `objectId` into the circle of `range` around `point` and keep it there. */
  readonly SendAnimals: { readonly objectId: number; readonly point: MissionPoint; readonly range: number };
  /** Whether the wild animals of group `objectId` stand on their own points, alone. */
  readonly SetAnimalsHoldPlace: { readonly objectId: number; readonly active: boolean };
  /** As `SetMapAreaMarker`, with a ring of fire on the ground in place of the work flags. */
  readonly SetMapAreaMarkerFire: {
    readonly point: MissionPoint;
    readonly range: number;
    readonly flag: boolean;
    readonly index: number;
  };
  /** Send every human with id `humanId` through `points` in order, from the last back with `reverse`,
   *  and at the end do `atEnd`; with `peaceful` nobody attacks what he meets on the way. */
  readonly SendHumanAlongRoute: {
    readonly humanId: number;
    readonly points: readonly MissionPoint[];
    readonly reverse: boolean;
    readonly atEnd: RouteEnd;
    readonly peaceful: boolean;
  };
  /** As `SendHumanAlongRoute`, for every vehicle with id `vehicleId`. */
  readonly SendVehicleAlongRoute: {
    readonly vehicleId: number;
    readonly points: readonly MissionPoint[];
    readonly reverse: boolean;
    readonly atEnd: RouteEnd;
    readonly peaceful: boolean;
  };
  /** Heal every living person of `player`, of every player for 20, within `range` of `point` by
   *  `amount`; with `beyondFull` past his full hit points up to the most a temple's blessing raises
   *  them to. */
  readonly HealHumansInAreaBy: {
    readonly player: number;
    readonly point: MissionPoint;
    readonly range: number;
    readonly amount: number;
    readonly beyondFull: boolean;
  } & InPercent;
  /** Wound every living member of group `humanId` by `amount`, as `DamageHumansInArea` wounds. */
  readonly DamageHumans: { readonly humanId: number; readonly amount: number } & InPercent;
  /** Kill every living member of group `humanId` within `range` of `point`, or on the whole map. */
  readonly KillHumans: {
    readonly humanId: number;
    readonly point: MissionPoint;
    readonly range: number;
    readonly wholeMap: boolean;
  };
  /** Dress every living member of group `humanId` in the `randompalette.ini` recipes `palettes`, laid in
   *  order; none gives each his own look back. */
  readonly DressHumans: { readonly humanId: number; readonly palettes: readonly string[] };
  /** Heal every living member of group `humanId` by `amount`, as `HealHumansInAreaBy` heals. */
  readonly HealHumans: {
    readonly humanId: number;
    readonly amount: number;
    readonly beyondFull: boolean;
  } & InPercent;
  /** Set (`flag`) or clear behaviour mask `amount` on every living person of `player`, of every player
   *  for 20, within `range` of `point`; for `seconds`, after which each bit the line changed goes back,
   *  or for good with 0. */
  readonly SetHumansBehaviourInArea: {
    readonly player: number;
    readonly point: MissionPoint;
    readonly range: number;
    readonly amount: number;
    readonly flag: boolean;
    readonly seconds: number;
  };
  readonly RepairHouses: { readonly objectId: number; readonly amount: number } & InPercent;
  readonly SetHousesHitpoints: { readonly objectId: number; readonly amount: number } & InPercent;
  readonly SetVehiclesHitpoints: { readonly vehicleId: number; readonly amount: number } & InPercent;
  readonly AddFishInArea: { readonly point: MissionPoint; readonly range: number; readonly amount: number };
  readonly RemoveFishInArea: { readonly point: MissionPoint; readonly range: number };
  /** Remove every standing landscape named `landscape` within `range` of `point`, or on the whole map. */
  readonly RemoveLandscapeTypeInArea: {
    readonly landscape: string;
    readonly point: MissionPoint;
    readonly range: number;
    readonly wholeMap: boolean;
  };
  /** Highlight interface control `control` for `player` while it is on screen, with an optional
   *  bubble text. */
  readonly HighlightControl: {
    readonly player: number;
    readonly control: UiControl;
    readonly stringId?: number;
  };
  /** Highlight the construction window's entry of `houseType` for `player`, as {@link HighlightControl}. */
  readonly HighlightBuilding: {
    readonly player: number;
    readonly houseType: MissionNameRef;
    readonly stringId?: number;
  };
  /** Take every highlight of `player` away. */
  readonly ClearHighlights: { readonly player: number };
  /** Point at the humans of group `humanId` for `player`, wherever they walk, as {@link HighlightControl}. */
  readonly HighlightHumans: {
    readonly player: number;
    readonly humanId: number;
    readonly stringId?: number;
  };
  /** Change the music `player` hears, until another line changes it again; with `once`, play it one
   *  pass instead, and the music the seat heard before plays on. */
  readonly PlayMusic: { readonly player: number; readonly music: ScriptMusic; readonly once?: true };
  /** Every member of group `humanId` who fights with `weapon` takes up a fresh `newWeapon` instead. */
  readonly ReplaceHumansWeapon: {
    readonly humanId: number;
    readonly weapon: MissionNameRef;
    readonly newWeapon: MissionNameRef;
  };
  /** While `lootless`, a fallen human of `player` drops nothing. */
  readonly SetPlayerLootless: { readonly player: number; readonly lootless: boolean };
  /** The whole world's light falls toward a night, `darknessPct` of the way to a full one, for every
   *  player; 0 lifts it. */
  readonly SetDarkness: { readonly darknessPct: number };
  /** Show `player` the hexagon of `range` map points around `point` as its own eye would, for
   *  `seconds`; then fog of war takes it back. */
  readonly ExploreAreaFor: {
    readonly player: number;
    readonly point: MissionPoint;
    readonly range: number;
    readonly seconds: number;
  };
  /** Shrink the sight of every eye of `player` (people, buildings, vehicles) to at most `range` map
   *  points; without `range`, give it its own sight back. */
  readonly LimitSight: { readonly player: number; readonly range?: number };
  /** Play the map's film `film`, by its place among the map's films, for `player`. */
  readonly PlayVideo: { readonly player: number; readonly film: number };
  /** Hold `player`'s view at `point`, which the player cannot move or zoom, for `seconds`, or until
   *  `UnfixCameraPosition` with 0. */
  readonly FixCameraPosition: {
    readonly player: number;
    readonly point: MissionPoint;
    readonly seconds: number;
  };
  /** Give `player` the view back from `FixCameraPosition`. */
  readonly UnfixCameraPosition: { readonly player: number };
  /** Apply `effect` at `amountPct` percent (1..100) to living people of `player` within `range` of `point`. */
  readonly ApplyEffectInArea: {
    readonly player: number;
    readonly point: MissionPoint;
    readonly range: number;
    readonly effect: ScriptEffect;
    readonly amountPct: number;
  };
  /** Apply `effect` at `amountPct` percent (1..100) to living members of group `humanId`. */
  readonly ApplyEffectToHumans: {
    readonly humanId: number;
    readonly effect: ScriptEffect;
    readonly amountPct: number;
  };
  /** Show button `button`, by its place in the script's buttons, to `player`; its lock stays as it is. */
  readonly ShowButton: { readonly button: number; readonly player: number };
  /** Take the button away from `player`. */
  readonly HideButton: { readonly button: number; readonly player: number };
  /** Refuse `player`'s press of the button, with an optional reason text, whether or not the seat
   *  holds it shown. */
  readonly LockButton: { readonly button: number; readonly player: number; readonly stringId?: number };
  /** Take `player`'s press of the button again. */
  readonly UnlockButton: { readonly button: number; readonly player: number };
  /** Ask `player` question `question`, by its place in the script's questions; it stays open until the
   *  seat picks an answer. */
  readonly AskQuestion: { readonly question: number; readonly player: number };
  /** Take question `question` back from `player` unanswered. */
  readonly CloseQuestion: { readonly question: number; readonly player: number };
}

/** What a person or a vehicle does at the last point of a route it was sent along: stand there, go on
 *  to the first point and round again, or turn and take the route back, again and again. */
export const ROUTE_ENDS = ['stay', 'loop', 'backAndForth'] as const;
export type RouteEnd = (typeof ROUTE_ENDS)[number];

/** Effects a mission rule may apply to living bodies. */
export const SCRIPT_EFFECTS = ['frost'] as const;
export type ScriptEffect = (typeof SCRIPT_EFFECTS)[number];

/** The music a script plays: the music the map or sub-map lists again, a piece of the original's
 *  soundtrack, or a recording of the map by its place among the map's recordings. */
export type ScriptMusic =
  | { readonly kind: 'listed' }
  | { readonly kind: 'piece'; readonly music: MapMusic }
  | { readonly kind: 'recording'; readonly recording: number };
export const OWN_GOAL_NAMES = [
  'False',
  'CounterIs',
  'Chance',
  'HumansHealthAtMost',
  'VehiclesHealthAtMost',
  'HousesHealthAtMost',
  'HumansCarryEquipment',
  'DefenceDied',
  'PlayerHouseSeen',
  'FindHousesByPlayersMM',
  'ButtonPressed',
  'QuestionAnswered',
] as const satisfies readonly (keyof OwnGoalArgs)[];
export const OWN_RESULT_NAMES = [
  'EquipHumans',
  'SetHumansHitpoints',
  'SetHumansScale',
  'SetHumansFrostBlows',
  'SetHumansFightExperience',
  'TurnHumansIntoAnimals',
  'TurnAnimalsIntoHumans',
  'SetCounter',
  'AddToCounter',
  'MovePlace',
  'ShowInfoCounter',
  'ActivateRandomMissions',
  'RunMissionResults',
  'ShowInfoCountdown',
  'ShowNotice',
  'DamageHumansInArea',
  'HealHumansInAreaBy',
  'DamageHumans',
  'KillHumans',
  'DressHumans',
  'HealHumans',
  'SetHumansBehaviourInArea',
  'RepairHouses',
  'SetHousesHitpoints',
  'SetVehiclesHitpoints',
  'AddFishInArea',
  'RemoveFishInArea',
  'RemoveLandscapeTypeInArea',
  'HighlightControl',
  'HighlightBuilding',
  'ClearHighlights',
  'HighlightHumans',
  'PlayMusic',
  'ReplaceHumansWeapon',
  'SetPlayerLootless',
  'SetDarkness',
  'ApplyEffectInArea',
  'ApplyEffectToHumans',
  'PlayVideo',
  'ExploreAreaFor',
  'LimitSight',
  'ShowButton',
  'HideButton',
  'LockButton',
  'UnlockButton',
  'AskQuestion',
  'CloseQuestion',
  'FixCameraPosition',
  'UnfixCameraPosition',
  'SendAnimals',
  'SetAnimalsHoldPlace',
  'SetMapAreaMarkerFire',
  'SendHumanAlongRoute',
  'SendVehicleAlongRoute',
] as const satisfies readonly (keyof OwnResultArgs)[];

/** Parameters of our own on the original's casualty goals: with `sinceActivation` a goal counts only
 *  what its tally gained since its mission was last switched on. */
interface SinceActivation {
  readonly sinceActivation?: true;
}
export interface AddedGoalParams {
  readonly NumberOfHumansDied: SinceActivation;
  readonly SoldiersDied: SinceActivation;
  readonly NumberOfHumansKilled: SinceActivation;
  /** With `minSeconds` the goal draws its span from that many seconds up to its own, both included,
   *  in place of the original's draw from half of them. */
  readonly RandomTimeGone: { readonly minSeconds?: number };
}

/** Where a number source counts: the whole map, or within `range` of `point`. */
interface CountedIn extends PlacesNow {
  readonly player: number;
  readonly point: MissionPoint;
  readonly range: number;
  readonly wholeMap: boolean;
}

/** A number the game reads from the running map as it judges or runs a line (`NumberSource` of the map
 *  format). */
export type MissionNumberSource =
  | { readonly kind: 'counter'; readonly counter: number }
  | ({ readonly kind: 'people' | 'soldiers' | 'civilians' } & CountedIn)
  | { readonly kind: 'peopleLost' | 'soldiersLost' | 'peopleKilled'; readonly player: number }
  | ({ readonly kind: 'goods'; readonly good: MissionNameRef } & CountedIn)
  | ({ readonly kind: 'buildings'; readonly houseType: MissionNameRef } & CountedIn)
  | ({ readonly kind: 'vehicles'; readonly vehicleType: MissionNameRef } & CountedIn)
  | ({ readonly kind: 'animals'; readonly tribe: MissionNameRef } & CountedIn)
  | {
      readonly kind: 'group';
      readonly group: number;
      readonly groupKind: MissionGroupKindName;
    };

/** The kind of a group a place or a counted number follows. */
export type MissionGroupKindName = 'people' | 'vehicles' | 'buildings' | 'animals';

/** Where a place of a line stands now, in place of the point its parameters hold: where a group stands,
 *  or where the script last moved place `place`, by its index in the script's places. The parameters are
 *  the point's one, or its two coordinates' each. */
export type MissionPlaceNow = {
  readonly params: readonly [point: string] | readonly [hx: string, hy: string];
} & (
  | { readonly kind: 'group'; readonly group: number; readonly groupKind: MissionGroupKindName }
  | { readonly kind: 'moved'; readonly place: number }
);

/** What names a place by parameters may carry beside them: where each of its places that moves stands. */
export interface PlacesNow {
  readonly at?: readonly MissionPlaceNow[];
}

/** What a goal or result of any opcode may carry beside its parameters, ours alone: `live` gives a
 *  parameter by name the source its number is read from, in place of the number it holds. */
export interface LiveParams extends PlacesNow {
  readonly live?: Readonly<Record<string, MissionNumberSource>>;
}

/** What a goal of any opcode may carry beside its parameters, ours alone: `negated` holds where the
 *  goal's own test fails and fails where it holds; an unknown answer stays unknown. */
export interface GoalModifiers {
  readonly negated?: true;
}

/**
 * Parameters of our own on the original's results: what the original reads out of a sentinel value,
 * said outright. `wholeMap` is its zero in the point or range of `ExploreArea`, `clear` its point
 * (0, 0) of `SetGuiMarker`.
 */
export interface OwnResultParams {
  readonly ExploreArea: { readonly wholeMap: boolean };
  readonly SetGuiMarker: { readonly clear: boolean };
}

/** What a counting info line counts in place of its viewer's own units: the units of every seat at
 *  enemy stance with the viewer, either way. */
export const INFO_COUNT_ENEMIES = 'enemies';

/** Whose units a counting info line counts where its line names it: one seat's, or its viewer's
 *  enemies'. Absent, the viewer's own, as the original counts. */
type InfoCounted = { readonly counted?: number | typeof INFO_COUNT_ENEMIES };

/** Parameters of our own on the original's results that no original line holds: with `percent` a house
 *  damage line takes that share of each house's full hit points. A sound plays for `player` alone where
 *  it names one, alike everywhere without `point`, and the map's recording `recording`, by its place
 *  among the map's recordings, in place of the game's sound `sound`. A briefing page opens for `player`
 *  alone where it names one. A send with `peaceful` walks its fighters too, so nobody attacks on the
 *  way. */
interface AddedResultParams {
  readonly PlayCutscene: { readonly player?: number };
  readonly SendHuman: { readonly peaceful?: boolean };
  readonly InfoCountGoodsInArea: InfoCounted;
  readonly InfoCountHousesInArea: InfoCounted;
  readonly InfoCountHumenInArea: InfoCounted;
  readonly InfoCountSoldiersInArea: InfoCounted;
  readonly InfoCountAnimalsInArea: InfoCounted;
  readonly RemoveHPsOfHousesInArea: InPercent;
  readonly RemoveHPsOfHousesInAreaX: InPercent;
  readonly PlaySound: {
    readonly player?: number;
    readonly point?: MissionPoint;
    readonly sound?: number;
    readonly recording?: number;
  };
}

/** What a lowered line names beside a person's job, which then is his profession's: a soldier's weapon
 *  good, a person's stage of life before grown, a woman's sex and the hero a person of the hero
 *  profession is. Absent, a soldier is unarmed and a person grown and a man. */
type NamedPerson = {
  readonly weapon?: MissionNameRef;
  readonly stage?: PersonStage;
  readonly female?: true;
  readonly hero?: MissionNameRef;
};

/** Whether a lowered line that makes people names their people: they are then of that people, not their
 *  seat's (`figureMembership`), and a seat's change of nation leaves them as they are. */
type PinnedPeople = { readonly pinned?: true };

/** The `randompalette.ini` recipes of the people group a lowered line puts the people it makes in, which
 *  dress each of them as they dress a placed member. */
type DressedPeople = { readonly palettes?: readonly string[] };

/** What a lowered line that makes people names: a person the job of his profession, with what
 *  {@link NamedPerson} names beside it, a monster its species alone, which holds no job. */
type SpawnedPerson = NamedPerson &
  PinnedPeople &
  DressedPeople & { readonly job?: MissionNameRef; readonly species?: MissionNameRef };

/**
 * The parameters of ours a lowered line of the people it counts or makes carries: the original folds a
 * soldier's weapon, a person's stage, a woman's sex, a hero and a monster's species into the job, so an
 * original's line never holds them. A vehicle line pins the captain it makes when it names its people.
 */
interface LoweredPersonParams {
  readonly BuildHumans: NamedPerson;
  readonly CheckHumanJob: NamedPerson;
  readonly HumanAttachedToWorkHouse: NamedPerson;
  readonly SetHuman: SpawnedPerson;
  readonly SetHumanX: SpawnedPerson;
  readonly SetVehicle: PinnedPeople;
}

/** An unmatched opcode name resolves to index 0: goal `True`, result `None`. */
export const UNKNOWN_OPCODE_INDEX = 0;

type OpcodeRows = readonly OpcodeRow[];

export type NameOf<R extends OpcodeRows> = R[number][0];
export type RowOf<R extends OpcodeRows, N extends NameOf<R>> = Extract<
  R[number],
  readonly [N, ...MissionParamKind[]]
>;
export type ParamsOf<R extends OpcodeRow> = R extends readonly [string, ...infer P extends MissionParamKind[]]
  ? P
  : never;

/** The decoded form of one table: an opcode-tagged union carrying that opcode's own parameters. */
export type Decoded<R extends OpcodeRows> = {
  [N in NameOf<R>]: { readonly opcode: N } & MissionArgs<ParamsOf<RowOf<R, N>>>;
}[NameOf<R>];

type Own<Args> = { [N in keyof Args]: { readonly opcode: N } & Args[N] }[keyof Args];
/** `Op` with its opcode's own parameters, which stand in for a parameter of the original's of the same
 *  name. */
type WithOwnParams<Op, Params> = Op extends { readonly opcode: infer N }
  ? N extends keyof Params
    ? Omit<Op, keyof Params[N]> & Params[N]
    : Op
  : never;

/** A goal or result of the original's table, as a lowered line names it: the original's parameters, and
 *  beside a person's job those of ours that name who he is ({@link LoweredPersonParams}). */
export type OriginalGoal = WithOwnParams<Decoded<typeof MISSION_GOALS>, LoweredPersonParams>;
export type OriginalResult = WithOwnParams<
  WithOwnParams<Decoded<typeof MISSION_RESULTS>, OwnResultParams>,
  LoweredPersonParams
>;
/** A goal or result the game runs: the original's, but {@link RESULTS_NOT_RUN}, or one of ours. */
export type MissionGoal = (WithOwnParams<OriginalGoal, AddedGoalParams> | Own<OwnGoalArgs>) &
  GoalModifiers &
  LiveParams;
export type MissionResult = (
  | Exclude<WithOwnParams<OriginalResult, AddedResultParams>, { readonly opcode: ResultNotRun }>
  | Own<OwnResultArgs>
) &
  LiveParams;
export type MissionGoalName = MissionGoal['opcode'];
export type MissionResultName = MissionResult['opcode'];
