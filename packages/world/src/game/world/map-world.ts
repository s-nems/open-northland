import type { ContentIr } from '@open-northland/content/ir/rows';
import { spawnMapPalisades } from '@open-northland/content/map/palisades';
import type {
  ContentSet,
  LoweredMapScript,
  MapDiplomacy,
  MapSpecialItem,
  NodeBox,
  TerrainEntities,
  TerrainMapFile,
} from '@open-northland/data';
import { customRulesPatch } from '@open-northland/lockstep';
import {
  components,
  type Entity,
  FOG_MODE,
  type LandscapeCountsCache,
  restoreSimulation,
  type SaveGame,
  type Simulation,
  type TerrainGraph,
  type TerrainMap,
  TICKS_PER_MINUTE,
  warmWorldIndexes,
} from '@open-northland/sim';
import { playerTribe } from '../map/roster.js';
import { grantStartingPapers } from '../map/starting-papers.js';
import { resolveAiControlPolicy } from '../match/ai-control-policy.js';
import { multiplayerMatchGoals } from '../match/participants.js';
import type { SeatTribeRemap } from '../match/seat-tribes.js';
import { applySessionRuleOverrides, depositYieldOf, type SimSessionRules } from '../match/session-rules.js';
import {
  resolveWorldContent,
  spawnMapBerryBushes,
  spawnMapChests,
  spawnMapFields,
  spawnMapGroundGoods,
  spawnMapResources,
  type WorldContentOptions,
} from '../sandbox/index.js';
import {
  authoredCatalogExtras,
  demoWorldBase,
  type MapScriptWorld,
  resolveAuthoredPlacements,
  runAuthoredMap,
  runBareMap,
  runDemoWorld,
  setupPlacementTribes,
  type WorldSetup,
  withNeutralRosterPairs,
} from './index.js';
import { buildScriptLandscapeTerrain, patchedScriptLandscapeTerrain } from './script-landscape.js';

/**
 * The world the `?map=` entry plays on, assembled from decoded map data alone. It needs no renderer or
 * canvas, so the headless real-content harness builds the same world the browser boots on.
 */

export type MapWorldKind = 'authored' | 'bare' | 'demo';

export interface MapWorldOptions extends SimSessionRules {
  readonly missions?: boolean | null;
  /** What the script's first counters start at, by index, in place of its own start values. */
  readonly counterStarts?: readonly number[];
  readonly diplomacy?: readonly MapDiplomacy[];
  readonly seed: number;
  /** The map's terrain, or null when no map id resolved. */
  readonly map: TerrainMapFile | null;
  /** The map's authored units, lowered from its script document, when it has one. */
  readonly entities?: TerrainEntities;
  /** The served content IR. Null plays the demo strip, which the `?map=` entry never reaches: it halts
   *  on the missing terrain set first. */
  readonly ir: ContentIr | null;
  readonly content: WorldContentOptions;
  readonly machineSeats: readonly number[];
  /** Seats whose authored placements and walls the world leaves out. */
  readonly absentSeats?: readonly number[];
  /** Seats nobody plays that stand on the map, which its script feeds nothing like the absent ones. */
  readonly idleSeats?: readonly number[];
  /** The seats the session's {@link SimSessionRules.peace} binds; an absent seat among them is dropped. */
  readonly peaceSeats?: readonly number[];
  /** Computer seats that enable all modules their tribe supports instead of the map’s toggles. */
  readonly computerSeats?: readonly number[];
  /** How hard each computer seat the session names plays; an unnamed one plays hard. */
  readonly computerDifficulties?: ReadonlyMap<number, components.ComputerDifficulty>;
  readonly playerRoster?: LoweredMapScript['players'];
  /** The tribes a changed seat's authored placements take; the map's own when omitted. */
  readonly seatTribes?: SeatTribeRemap;
  /** Seats that get the assistant's starting switches, excluding machine seats without autonomous control. */
  readonly assistantSeats: readonly number[];
  /** Override the authored participant roster; an empty list runs no match. */
  readonly matchParticipants?: readonly number[];
  /** The two seats a duel counts, whomever else the roster or the map puts in the match. */
  readonly duelSeats?: readonly number[];
  /** The map script's authored `specialItems` rows, the papers each player starts with. */
  readonly specialItems?: readonly MapSpecialItem[];
  /** What the map's script contributes: the authored `diplomacy` rows (a roster pair they leave unset
   *  starts neutral, and a world without a roster keeps every pair hostile) and the resolved mission
   *  triggers, which run unless explicitly disabled. */
  readonly script?: MapScriptWorld;
  /** Owner of the demo strip's entities, reached only when no map decodes; omitted leaves them neutral. */
  readonly demoOwner?: number;
  /** True as the entry runs it. The headless harness turns bushes off for scenarios that ignore food. */
  readonly berryBushes?: boolean;
  /** The terrain of an earlier world of this `map`, `ir` and content, which is stepped no more: the
   *  world takes it over instead of making its own. */
  readonly terrain?: WorldTerrain;
  /** Where the world starts its landscape block counts from, held by a caller that builds many worlds
   *  on one terrain. */
  readonly landscapeCounts?: LandscapeCountsCache;
  /** False for a world that is never stepped, as the editor's preview: its derived indexes build on their
   *  first read instead of ahead of the first tick. True when omitted. */
  readonly stepped?: boolean;
}

/**
 * The parts of a map world that read only the map's ground, heights, water and landscape objects and
 * the content's landscape types, so a later world of the same map and content can take them over.
 */
export interface WorldTerrain {
  /** The map at the collision resolution the sim runs on. */
  readonly collision: TerrainMap;
  readonly graph: TerrainGraph;
}

/**
 * `previous`, the terrain of a world of a map whose lowering differs from `map`'s only on the nodes of
 * `changed`, in its continents and, where `objectsChanged`, in its objects, made again for `map` of the
 * same IR and content: what a world built of `map` makes, at a cost that follows `changed` but for
 * copying lanes and listing the objects. Null where the collision is not made that way.
 */
export function patchedWorldTerrain(
  previous: WorldTerrain,
  map: TerrainMapFile,
  ir: ContentIr,
  changed: NodeBox | null,
  objectsChanged: boolean,
): WorldTerrain | null {
  const collision = patchedScriptLandscapeTerrain(previous.collision, map, ir, changed, objectsChanged);
  if (collision === null) return null;
  return { collision, graph: previous.graph.patched(collision, changed) };
}

export interface MapWorld {
  readonly sim: Simulation;
  readonly kind: MapWorldKind;
  /** Each spawned harvestable's placement ordinal in the map's object list: the join back to the static
   *  layer's sprite for that placement. */
  readonly harvestablePlacements: readonly (readonly [Entity, number])[];
  /** Fields, chests and ground-goods placements, whose entities the sim draws from tick zero. */
  readonly pooledPlacements: readonly number[];
  /** What a later world of the same map and content takes over; null for the demo strip. */
  readonly terrain: WorldTerrain | null;
}

/** Placements are queued commands: one tick drains them, so the start-camera focus sees entities a
 *  0-tick snapshot would not, while leaving the spawned settlers at their start. */
const PLACEMENT_DRAIN_TICKS = 1;

/** Session rules and visibility are applied before the briefing can pause the world. */
export function buildMapWorld(options: MapWorldOptions): MapWorld {
  const absent = new Set([
    ...(options.absentSeats ?? []),
    ...(options.playerRoster ?? []).filter((slot) => slot.type === 'none').map((slot) => slot.player),
  ]);
  options = {
    ...options,
    absentSeats: [...absent],
    machineSeats: options.machineSeats.filter((seat) => !absent.has(seat)),
    assistantSeats: options.assistantSeats.filter((seat) => !absent.has(seat)),
  };
  const terrain = options.terrain?.collision ?? collisionTerrain(options.map, options.ir);
  const { sim, kind } = runWorld(options, terrain);
  setupPlacementTribes(sim, options.playerRoster, options.machineSeats);
  applySessionRules(sim, options);
  const { harvestablePlacements, pooledPlacements } = sim.world.deferChangeFeeds(() =>
    spawnHarvestables(sim, options),
  );
  sim.step();
  if (options.stepped !== false) warmWorldIndexes(sim);
  enableScript(sim, options);
  const graph = sim.terrain;
  return {
    sim,
    kind,
    harvestablePlacements,
    pooledPlacements,
    terrain: terrain === null || graph === undefined ? null : { collision: terrain, graph },
  };
}

/** Whether the world runs its map's `[MissionData]` script; `?missions=off` keeps it off. */
function scriptedWorld(options: MapWorldOptions): boolean {
  return options.script?.missions !== undefined && options.missions !== false;
}

/** Enqueued after the boot step, so the script's load pass runs on the first live tick, where the
 *  frame loop collects its opening briefing; a boot tick's events reach nobody. */
function enableScript(sim: Simulation, options: MapWorldOptions): void {
  const enabled = options.missions ?? (scriptedWorld(options) ? true : null);
  if (enabled === null) return;
  const { counterStarts = [] } = options;
  sim.enqueueSetup({
    kind: 'setMissionsEnabled',
    enabled,
    ...(counterStarts.length === 0 ? {} : { counterStarts }),
  });
}

/** The base grid bakes ground classes and bridge deck walkability; the other map objects keep their
 *  own collision, so a felled tree or a razed wall frees its ground. */
function collisionTerrain(map: TerrainMapFile | null, ir: ContentIr | null): TerrainMap | null {
  if (map === null || ir === null) return null;
  return buildScriptLandscapeTerrain(map, ir);
}

function runWorld(
  options: MapWorldOptions,
  terrain: TerrainMap | null,
): { sim: Simulation; kind: MapWorldKind } {
  const { ir, seed, content } = options;
  // The machine seats' units take the AI rules; set before the placements, which stamp them.
  const customRules = customRulesPatch(options, options.machineSeats);
  const custom = customRules === null ? {} : { customRules };
  if (terrain === null) {
    const demo = {
      ...content,
      ...(options.demoOwner !== undefined ? { owner: options.demoOwner } : {}),
      ...custom,
    };
    return { sim: runDemoWorld(seed, PLACEMENT_DRAIN_TICKS, demo), kind: 'demo' };
  }
  const rows = options.diplomacy ?? options.script?.diplomacy ?? [];
  const roster = (options.playerRoster ?? []).map((row) => row.player);
  const script = { ...options.script, diplomacy: withNeutralRosterPairs(roster, rows), ...custom };
  const takeover = {
    ...(options.terrain === undefined ? {} : { terrain: options.terrain.graph }),
    ...(options.landscapeCounts === undefined ? {} : { landscapeCounts: options.landscapeCounts }),
  };
  if (options.entities !== undefined && ir !== null) {
    const authored = runAuthoredMap(
      seed,
      PLACEMENT_DRAIN_TICKS,
      terrain,
      options.entities,
      ir,
      content,
      script,
      options.absentSeats,
      options.seatTribes,
      takeover,
    );
    if (authored !== null) return { sim: authored, kind: 'authored' };
  }
  return { sim: runBareMap(seed, terrain, content, script, takeover), kind: 'bare' };
}

function applySessionRules(sim: Simulation, options: MapWorldOptions): void {
  const scripted = scriptedWorld(options);
  applySessionRuleOverrides(sim, {
    fog: options.fog ?? (scripted ? FOG_MODE.CLASSIC : null),
    progression: options.progression,
    needs: options.needs,
    alliedVision: options.alliedVision,
    storageCapacity: options.storageCapacity,
  });
  const computerDisabled = new Set<number>();
  for (const seat of options.machineSeats) {
    const control = resolveAiControlPolicy(
      sim.content,
      seat,
      options.playerRoster ?? [],
      options.script,
      options.computerSeats?.includes(seat) === true ? 'computer' : 'map-ai',
    );
    if (
      control.computerEnabled === false ||
      components.COMPUTER_MODULE_IDS.every((id) => control.modules?.[id] === false)
    )
      computerDisabled.add(seat);
    const difficulty = options.computerDifficulties?.get(seat);
    sim.enqueueSetup({
      kind: 'setAiControl',
      player: seat,
      enabled: true,
      ...control,
      ...(difficulty === undefined ? {} : { difficulty }),
    });
  }
  // Original behavior: the assistant's switches start off for every player and only a chest-window
  // command turns them on, so no computer seat ever sends its people for gear. Here the tool upgrade
  // starts on, the computer player switches the rest of its own on, and a map AI camp keeps them off.
  startAssistantSwitches(
    sim,
    options.assistantSeats.filter((seat) => !computerDisabled.has(seat)),
  );
  grantStartingPapers(sim, options.specialItems ?? []);
  // After the starting papers, so a ban keeps a colony seat's headquarters paper. Every world starts with
  // papers on, so only a ban is enqueued.
  if (options.papers === false) sim.enqueueSetup({ kind: 'setPapersEnabled', enabled: false });
  openPeace(sim, options);
  const unplayed = [...(options.absentSeats ?? []), ...(options.idleSeats ?? [])];
  if (unplayed.length > 0) sim.enqueueSetup({ kind: 'setUnplayedSeats', players: unplayed });
  const participants = (
    options.matchParticipants ?? (scripted ? options.script?.participants : undefined)
  )?.filter((seat) => !options.absentSeats?.includes(seat));
  if (participants !== undefined) {
    const { script, duelSeats } = options;
    const table =
      script?.victory === 'goals' ? (scripted ? script.goals : script.scriptlessGoals) : undefined;
    const goals = table ?? (duelSeats === undefined ? undefined : SCRIPT_VERDICT_GOALS);
    const victory = goals !== undefined ? 'goals' : scripted ? (script?.victory ?? 'script') : 'elimination';
    sim.enqueueSetup({
      kind: 'setMatchParticipants',
      players: participants,
      victory,
      ...(victory === 'goals' && goals !== undefined ? { goals, goalSeats: immortalSeats(options) } : {}),
      ...(duelSeats === undefined ? {} : { duel: duelSeats }),
    });
  }
}

/** The table a duel plays by on a map without one: what the map's script says of a seat. */
const SCRIPT_VERDICT_GOALS = multiplayerMatchGoals([], { won: true, failed: true });

/** The lobby peace from the match start; no rule, or no seat left to bind, enqueues nothing. */
function openPeace(sim: Simulation, options: MapWorldOptions): void {
  if (options.peace === null) return;
  const players = (options.peaceSeats ?? []).filter((seat) => !options.absentSeats?.includes(seat));
  if (players.length === 0) return;
  const untilTick = options.peace * TICKS_PER_MINUTE;
  sim.enqueueSetup({ kind: 'setPeaceTime', untilTick, players });
}

/** The map's seats that cannot die and are on the map: no participants, yet a goal row can decide them. */
function immortalSeats(options: MapWorldOptions): number[] {
  const absent = new Set(options.absentSeats);
  const roster = new Set((options.playerRoster ?? []).map((row) => row.player));
  return (options.script?.neverDies ?? []).filter((seat) => roster.has(seat) && !absent.has(seat));
}

/** The world-build inputs a restore reuses: identity only, since placements, session rules, AI seats
 *  and harvestables are already in the saved state. */
export type RestoreWorldOptions = Pick<
  MapWorldOptions,
  'map' | 'entities' | 'ir' | 'content' | 'demoOwner' | 'playerRoster' | 'script'
> & {
  /** The rules fingerprint of the map the documents are; a save taken on other rules is refused. */
  readonly mapRulesFingerprint?: string;
};

export interface RestoredMapWorld {
  readonly sim: Simulation;
  readonly kind: MapWorldKind;
}

/**
 * Resolve the exact terrain and content a fresh {@link buildMapWorld} would and restore the save onto
 * them. Throws when the save does not fit the resolved world; app-layer round-trip tests hold both
 * paths to the same resolution.
 */
export function restoreMapWorld(options: RestoreWorldOptions, save: SaveGame): RestoredMapWorld {
  const terrain = collisionTerrain(options.map, options.ir);
  const rules =
    options.mapRulesFingerprint === undefined ? {} : { mapRulesFingerprint: options.mapRulesFingerprint };
  if (terrain === null) {
    const demo = {
      ...options.content,
      ...(options.demoOwner !== undefined ? { owner: options.demoOwner } : {}),
    };
    const base = demoWorldBase(demo);
    return {
      sim: restoreSimulation(save, { content: base.content, map: base.terrain, ...rules }),
      kind: 'demo',
    };
  }
  const authored = authoredWorldContent(terrain, options);
  const ai = options.script?.ai;
  const sim = restoreSimulation(save, {
    content: authored ?? resolveWorldContent(terrain, options.content),
    map: terrain,
    ...(options.script?.missions !== undefined ? { missions: options.script.missions } : {}),
    ...(ai !== undefined && ai.length > 0 ? { mapAiScript: ai } : {}),
    ...rules,
  });
  return { sim, kind: authored !== null ? 'authored' : 'bare' };
}

/** The authored path's content, or null exactly when `runWorld` would fall through to the bare map. */
function authoredWorldContent(terrain: TerrainMap, options: RestoreWorldOptions): ContentSet | null {
  const { entities, ir } = options;
  if (entities === undefined || ir === null) return null;
  const { placements } = resolveAuthoredPlacements(entities, ir, terrain);
  if (placements.length === 0) return null;
  return resolveWorldContent(terrain, options.content, authoredCatalogExtras(placements, ir));
}

/** Spawned in the map's placement order after the placement tick, so ids mint deterministically behind
 *  the authored buildings and settlers. */
function spawnHarvestables(
  sim: Simulation,
  options: MapWorldOptions,
): Pick<MapWorld, 'harvestablePlacements' | 'pooledPlacements'> {
  const { map, ir } = options;
  if (map === null || ir === null) return { harvestablePlacements: [], pooledPlacements: [] };
  const depositYield = depositYieldOf(options);
  const resources = spawnMapResources(sim, map.objects, ir, depositYield);
  const fields = spawnMapFields(sim, map.objects, ir);
  const chests = spawnMapChests(sim, map.objects, ir);
  const goods = spawnMapGroundGoods(sim, map.objects, ir);
  const roster = options.playerRoster === undefined ? null : { players: options.playerRoster };
  const palisades = spawnMapPalisades(
    sim,
    map.objects,
    ir,
    (owner) => playerTribe(roster, owner),
    new Set(options.absentSeats),
  );
  const bushes = options.berryBushes === false ? null : spawnMapBerryBushes(sim, map.objects, ir);
  // Joined through forEach rather than spread: a spread of each map's entries allocates per entry before
  // this once-a-world pass is optimized.
  const harvestablePlacements: (readonly [Entity, number])[] = [];
  const pairUp = (placement: number, entity: Entity) => harvestablePlacements.push([entity, placement]);
  resources.placementByEntity.forEach(pairUp);
  bushes?.placementByEntity.forEach(pairUp);
  const pooledPlacements = [...fields.retiredPlacements, ...(bushes?.retiredPlacements ?? [])];
  const pool = (placement: number) => pooledPlacements.push(placement);
  chests.placementByEntity.forEach(pool);
  goods.placementByEntity.forEach(pool);
  palisades.forEach(pool);
  return { harvestablePlacements, pooledPlacements };
}

/** A playable map's one departure from the sim's all-off assistant: the tool upgrade starts on, where it
 *  waits for the iron tools switch. Scenes keep the sim default throughout. */
export function startAssistantSwitches(sim: WorldSetup, players: readonly number[]): void {
  for (const player of new Set(players)) {
    sim.enqueueSetup({ kind: 'setAssistantUpgradeTools', player, enabled: true });
  }
}
