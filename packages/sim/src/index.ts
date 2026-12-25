export type {
  AssistantArmingIntent,
  AssistantArmorOrder,
  AssistantCounterValues,
  AssistantGrantGroup,
} from './components/assistant.js';
export {
  PRODUCTION_COUNT_MAX,
  PRODUCTION_UNLIMITED,
  type ProductionCount,
  productionCountOf,
} from './components/economy/production.js';
export * as components from './components/index.js';
export type {
  MatchGoal,
  MatchOutcome,
  MatchRank,
  MatchRulesView,
  MatchVictory,
} from './components/match.js';
export { BRIEFING_HISTORY_LIMIT } from './components/missions/mission.js';
export {
  cameraFixAt,
  type HighlightTarget,
  type MissionPresentationView,
  type ScriptHighlight,
  type ScriptMusicChoice,
} from './components/missions/presentation.js';
// Fog mode ids, their two settings and the diplomacy stance union, flattened to the package root for
// render and app consumers.
/** The four need bars, the vocabulary the `orderNeed` command addresses one by. */
export type { NeedKind } from './components/needs.js';
export {
  PAPER_KINDS,
  PAPER_SLOTS,
  type Paper,
  type PaperKind,
  PLACING_PAPER_KINDS,
} from './components/players/papers.js';
export { buildTribes } from './components/players/placement.js';
export type { PlayerLedger } from './components/players/statistics/ledger.js';
export type { UnlockKind } from './components/players/unlocks.js';
export { roadShardKey } from './components/roads.js';
export {
  atPeace,
  type DiplomacyState,
  FOG_MODE,
  type FogMode,
  type FogSettings,
  fogModeOf,
  fogSettings,
  peaceHoldsUntilTick,
} from './components/rules.js';
export type {
  NeedDrain,
  NeedLevels,
  SettlerIdentity,
  SettlerNeedsView,
} from './components/settler.js';
export {
  CARRIER_WALK_RANGE_NODES,
  SIGNPOST_LINK_RANGE_NODES,
  WALK_RANGE_NODES,
} from './components/signpost.js';
export {
  type PlayerTradeOffer,
  TRADE_LIMIT_NONE,
  TRADE_ROUTE_HOUSES,
  type TradeImportMark,
  type TradeOfferChoice,
} from './components/trade.js';
export type { AtomicEffect } from './core/atomic-effect.js';
export type { Brand } from './core/brand.js';
export type { LoggedCommand } from './core/command-queue.js';
export {
  adminCommand,
  aiCommand,
  COMMAND_ENVELOPE_VERSION,
  type Command,
  type CommandEnvelope,
  type GroupActions,
  type GroupDestination,
  type GroupMember,
  type GroupWorker,
  MAX_UNIT_MEMBER_ACTIONS,
  MAX_UNIT_ORDER_MEMBERS,
  orderedSettlers,
  ownedEnvelope,
  type PlayerCommand,
  playerCommand,
  type SettlerEquipment,
  type SettlerEquipmentSlot,
  setupCommand,
  type UnitSelectionAction,
  type UnitSelectionCommand,
  type UnitSelfAction,
} from './core/commands/index.js';
export { parseCommandEnvelope, parseCommandLog } from './core/commands/parse.js';
export { cadaverGoodCycle } from './core/content-index/cadaver.js';
export {
  buildingLevelForType,
  constructionBillForType,
  harvestJobsOf,
  jobAllowsAtomic,
  stockSlotsForType,
  upgradeBillForType,
} from './core/content-index.js';
export {
  EventBuffer,
  eventNode,
  type MapNotice,
  type ScriptCameraFix,
  type ScriptCameraHold,
  type SimEvent,
  type SimEventKind,
  type SubMissionTransition,
  type WorkerRefusalReason,
} from './core/events.js';
export { type Fixed, fx, ONE } from './core/fixed.js';
export { FixedTimestep, MS_PER_TICK, TICKS_PER_MINUTE, TICKS_PER_SECOND } from './core/loop.js';
export { PersonalNames } from './core/personal-names.js';
export { Rng } from './core/rng.js';
export { codePointLength, hasControlCharacter } from './core/untrusted.js';
export { releaseStepCaches } from './ecs/step-caches.js';
export type { Component, Entity, MutationSink, SyncDomain } from './ecs/world.js';
export { SYNC_DOMAINS, World } from './ecs/world.js';
export { CORE_INVARIANTS, checkInvariants, type Invariant } from './harness/invariants.js';
export { type SeedAnimalsOptions, seedAnimalHerds } from './harness/populate.js';
export {
  type RunOptions,
  type ScenarioOptions,
  type ScenarioResult,
  scenario,
} from './harness/scenario.js';
export { type DigestInputDifference, diffDigestInputs } from './inspect/digest-inputs-diff.js';
export {
  type DigestComponentInputsJson,
  digestInputsFromJson,
  digestInputsToJson,
  type SyncDigestInputsJson,
} from './inspect/digest-inputs-json.js';
export {
  type DeltaDigest,
  type DigestMismatch,
  MirrorTruth,
} from './inspect/entity-digest.js';
export {
  dumpEntity,
  type EntityDump,
  type EntityTraceStep,
  traceEntity,
} from './inspect/entity-dump.js';
export {
  type Divergence,
  HashTrace,
  type HashTraceEntry,
  type HashTraceOptions,
} from './inspect/hashtrace.js';
export { homeFamilyCapacityView, homeWareStock, lodgingPiecesView } from './inspect/home-capacity.js';
export { type HouseholdGoodPolicyView, householdGoodPolicyView } from './inspect/household-policy.js';
export { clonePlain, cloneReadView } from './inspect/plain-clone.js';
export {
  type DeathLogEntry,
  type KilledKit,
  type PlayerCombatSummary,
  playerCombat,
  playerDeathLog,
} from './inspect/player-casualties.js';
export {
  type GoodRates,
  goodRates,
  type KilledKitSeries,
  type PlayerHistoryView,
  playerHistory,
  type SoldierKitSeries,
} from './inspect/player-history.js';
export {
  ECONOMY_WINDOW_TICKS,
  playerScore,
  type ScoreSample,
  scoreSeries,
} from './inspect/score/series.js';
export { KIT_POINT_TENTHS, type ScoreWeights, scoreWeights } from './inspect/score/weights.js';
export {
  type EntitySnapshot,
  entityById,
  type HomeQualityView,
  homeQualityView,
  indexOfEntity,
  indexOfEntityFrom,
  takeSnapshot,
  type WorldSnapshot,
} from './inspect/snapshot.js';
export {
  cloneEvents,
  SnapshotDeltaStream,
  type SnapshotDeltaStreamOptions,
} from './inspect/snapshot-clones.js';
export {
  deltaChanges,
  type EntityChange,
  type EntityDelta,
  type EntitySnapshotDelta,
  entityDeltas,
  packSnapshotDelta,
  type SnapshotDelta,
  touchedIds,
} from './inspect/snapshot-delta.js';
export {
  type ChangedEntity,
  type ComponentChange,
  diffSnapshots,
  type SnapshotDiff,
} from './inspect/snapshot-diff.js';
export {
  collectPositioned,
  countedBy,
  EntityGroups,
  entitiesWith,
  firstDifference,
  groupedBy,
  indexesOf,
  isPositioned,
  listedWhere,
  positionedWithin,
  type SnapshotIndexReader,
  type SnapshotIndexReads,
  type SnapshotIndexSpec,
  withComponent,
} from './inspect/snapshot-indexes.js';
export { SnapshotMirror } from './inspect/snapshot-mirror.js';
export { storageMinimumsView } from './inspect/storage-minimums.js';
export { bucketsReach, TILE_BUCKET_SIZE, type TileBox, TileBuckets } from './inspect/tile-buckets.js';
export {
  componentsAtTick,
  positionAt,
  type TickPosition,
  type WalkLegView,
  walkLegReach,
} from './inspect/walk-legs.js';
export type { BlockOverlay } from './nav/block-overlay.js';
export { ClearanceField, MAX_CLEARANCE_CLASS } from './nav/clearance.js';
export { formationNodes, pairBySpace } from './nav/formation.js';
export {
  cellAnchorNode,
  cellOfAnchorNode,
  cellOfNode,
  type HalfCellNode,
  HEX_HEADING_COUNT,
  hexNeighboursOf,
  type NodeArea,
  nodeHxOfPosition,
  nodeHyOfPosition,
  nodeOfPosition,
  positionOfNode,
  positionXOfNode,
  positionYOfNode,
  rowReachLeft,
  rowReachRight,
} from './nav/halfcell.js';
export { findPath, type SearchStats } from './nav/pathfinding/index.js';
export { type ReachArea, reachContains, unionReachAreas } from './nav/range-search.js';
export {
  buildTerrainGraph,
  type CellTerrainMap,
  DEFAULT_NODE_ROUGHNESS,
  DEFAULT_WATER_ROUGHNESS,
  halfCellMapFromCells,
  NO_COMPONENT,
  type NodeId,
  nodeLatticeDistance,
  TerrainGraph,
  type TerrainMap,
} from './nav/terrain/index.js';
export {
  LandscapePlacements,
  type LandscapeRemovalGroup,
  type ScriptLandscapePlacement,
  type ScriptLandscapeType,
} from './nav/terrain/landscapes.js';
export { HALF_COLUMN, worldDistance } from './nav/world-metric.js';
export { type DivergenceReport, localizeDivergence } from './replay/localize-divergence.js';
export {
  type RebaseInputs,
  type RebaseResult,
  rebaseContent,
} from './replay/rebase-content.js';
export { type ReplayOptions, type RunReplay, replay, stepReplaying } from './replay/replay.js';
export { scrubWindow } from './replay/scrub-window.js';
export {
  type CommandsSection,
  type ComponentSection,
  type EntitiesSection,
  type ExportSaveOptions,
  exportSaveGame,
  type FogSection,
  parseSaveGame,
  type RestoreOptions,
  type RngSection,
  restoreSimulation,
  SAVE_FORMAT_VERSION,
  SAVE_KIND,
  SAVE_MAP_KEY,
  type SavedCommand,
  type SaveGame,
  type SaveGameHeader,
  type SaveGameSection,
  savedMissionCounters,
  savedOnOtherMapRules,
  serializeSaveGame,
  serializeSaveGameParts,
  warmWorldIndexes,
  withMissionCounters,
  withSaveContinuation,
} from './save/index.js';
export { scanChangedBytes } from './simulation/changed-bytes.js';
// The idle-adult job key of the HUD population tally: a façade read view, not a system.
export { IDLE_JOB } from './simulation/hud.js';
export {
  GROUND_FACT,
  NO_TAKER,
  NODE_FACT,
  type NodeFactsAnswer,
  releaseNodeFactsScratch,
} from './simulation/node-facts.js';
export {
  type MooringAnswer,
  NODE_SET_STRIDE,
  NOT_IN_SET,
  type NodeGridAnswer,
  type NodeSetAnswer,
  nodeGridAccepts,
  nodeGridUpgradeReserve,
  nodeSetHas,
  nodeSetIndexOf,
  shipWaterWorkshopsOf,
} from './simulation/probe-answers.js';
export { fogViewOfMask, SHARED_SIGHT_VIEWER } from './simulation/read-seams.js';
export {
  type DigestComponentInputs,
  type FogMaskAnswer,
  type FogView,
  type PlacementAsk,
  type SimOptions,
  Simulation,
  type SyncDigest,
  type SyncDigestInputs,
  type SystemInstrument,
} from './simulation.js';
export type { GatheringTrade } from './systems/economy/gather-goods.js';
export {
  buildingWalkBodyOf,
  type ConstructionPlot,
  dynamicBlockOverlay,
  type PlacementProbe,
  type ResourceNodeSpec,
} from './systems/footprint/index.js';
export {
  createLandscapeCountsCache,
  type LandscapeCountsCache,
  type LandscapeEditView,
} from './systems/landscape/view.js';
export { RUIN_COLLAPSE_TICKS } from './systems/lifecycle/ruins.js';
export type { MatchGoalProgress } from './systems/match/index.js';
export type {
  InfoLineView,
  MissionDefinition,
  MissionGoalOp,
  MissionGroupKind,
  MissionHouseRef,
  MissionResultOp,
  MissionScript,
  MissionSeatTribe,
  MissionStatus,
  OpenQuestion,
  OpenTribute,
  ResolvedOp,
  ShownButton,
} from './systems/missions/index.js';
export {
  MISSION_HOUSE_NAME_FIELD,
  MISSION_LANDSCAPE_NAME_FIELD,
  missionResultsRun,
  SUCCESSFUL_IF,
} from './systems/missions/index.js';
export type { FormationOrder, FormationSlotGroup } from './systems/orders/formation-slots.js';
// The walk cadence (ticks per visual cell at cruise), exposed so render can tune animation cadence
// independently without restating the sim's travel time.
export type { PalisadeGateProbeResult } from './systems/palisades/index.js';
export type { UnlockStatus } from './systems/progression/index.js';
export * as systems from './systems/public.js';
export type {
  ConstructionShortfall,
  ConstructionSupply,
} from './systems/readviews/construction-supply.js';
export type { HerdWait } from './systems/readviews/herd-hold.js';
export type { EquipPickEntry, EquipSelectionPick, MilitaryMode } from './systems/readviews/index.js';
export type { WorkStatus } from './systems/readviews/work-status.js';
export type { SignpostProbe } from './systems/signposts/index.js';
export type { SignpostReachPost, SignpostReachView } from './systems/signposts/reach.js';
export {
  type BuildingGoodOutput,
  type BuildingIdleHint,
  type BuildingReport,
  type BuildingStage,
  type OutputWindow,
  type PlayerBuildingsView,
  playerBuildings,
} from './systems/statistics/buildings.js';
export { heapReach } from './systems/stores/seat-stock.js';
export type { TradeOffer, TraderShipState, TraderView, TradeStopView } from './systems/trade/index.js';
export { HULL_GAP_NODES } from './systems/vehicles/dock.js';
export type { MooringProbe, VehicleStockView, VehicleView } from './systems/vehicles/index.js';
export { FOG_STATE } from './systems/vision/index.js';
