import type {
  ContentSet,
  LoweredMapScript,
  MapAiSeat,
  MapDiplomacy,
  MapHumanName,
  MapHumanPalette,
  MapRelationFlag,
  MapTradeAgreement,
  MapWeatherRectangle,
} from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import {
  components,
  type MatchGoal,
  type MatchVictory,
  type MissionScript,
  type SimOptions,
  Simulation,
  systems,
  type TerrainMap,
} from '@open-northland/sim';
import type { AuthoredFamilyLink, AuthoredPlacement } from './authored-placements.js';

/** Decoded map setup and resolved mission definitions. */
export interface MapScriptWorld {
  readonly victory?: MatchVictory;
  /** A multiplayer map's goal table, which `goals` victory plays by. */
  readonly goals?: readonly MatchGoal[];
  /** The same table for a run with missions off, where no script verdict can raise a row. */
  readonly scriptlessGoals?: readonly MatchGoal[];
  /** The `playerneverdies` seats, which the goal table checks though they are no participants. */
  readonly neverDies?: readonly number[];
  readonly permissions?: LoweredMapScript['permissions'];
  readonly diplomacy?: readonly MapDiplomacy[];
  /** The `[playermisc]` relation rows; the ones that lock a pair's stances are stood up before tick 0. */
  readonly relationFlags?: readonly MapRelationFlag[];
  /** The `[AIData]` rows: the seat toggles the builder applies, and the scripted handlers' programs the
   *  simulation runs. */
  readonly ai?: readonly MapAiSeat[];
  readonly humanNames?: readonly MapHumanName[];
  /** The `[misc_humangraphics]` rows, laid over the placed humans carrying their ids. */
  readonly humanPalettes?: readonly MapHumanPalette[];
  /** The map's `tradeagreement` rows, registered before the first tick. */
  readonly tradeAgreements?: readonly MapTradeAgreement[];
  /** The map's `[misc_weather]` rectangles, laid down before the first tick and any script write. */
  readonly weather?: readonly MapWeatherRectangle[];
  readonly missions?: MissionScript;
  /** The seats the match counts, from the roster: every seat in use except the `playerneverdies` ones. */
  readonly participants?: readonly number[];
  /** The session's custom rules, which the world sets before its first placement, so whatever a
   *  placement stamps already reads them. A session adds them; a map never does. */
  readonly customRules?: components.CustomRulesPatch;
}

/**
 * A map's start stance table: `rows`, then `neutral` for every ordered pair of roster players they
 * leave unset. The original's loader fills an unset pair of existing players with neutral after it
 * reads `[playerdata]`, so two seats a map never names neither fight
 * nor ally. A world without a roster keeps the sim's everyone-hostile default.
 */
export function withNeutralRosterPairs(
  roster: readonly number[],
  rows: readonly MapDiplomacy[],
): readonly MapDiplomacy[] {
  const players = [...new Set(roster)].filter(components.isValidPlayer);
  const stated = new Set(rows.map((row) => `${row.from}:${row.to}`));
  const filled = [...rows];
  for (const from of players) {
    for (const to of players) {
      if (from !== to && !stated.has(`${from}:${to}`)) filled.push({ from, to, state: 'neutral' });
    }
  }
  return filled;
}

/** What a world takes over from the worlds built before it on one terrain. */
export type WorldTakeover = Pick<SimOptions, 'terrain' | 'landscapeCounts'>;

/** Every playable world runs with signpost confinement on, so a civilian acts only within its walk
 *  range and its player's caught network. Each builder enqueues it rather than the sim defaulting
 *  to it, which keeps pre-signpost goldens byte-identical. Diplomacy rows are enqueued here too -
 *  before the first tick, so no targeting pass ever runs on the everyone-hostile default - and a
 *  world without rows enqueues none, keeping its command stream byte-identical. */
export function newWorldSim(
  seed: number,
  map: TerrainMap,
  content: ContentSet,
  script: MapScriptWorld = {},
  takeover: WorldTakeover = {},
): Simulation {
  const diplomacy = script.diplomacy ?? [];
  const sim = new Simulation({
    seed,
    content,
    map,
    ...takeover,
    ...(script.missions !== undefined ? { missions: script.missions } : {}),
    ...(script.ai !== undefined && script.ai.length > 0 ? { mapAiScript: script.ai } : {}),
  });
  if (map.fishSwarms !== undefined && sim.terrain !== undefined) {
    systems.addFishSwarms(sim.world, sim.terrain, map.fishSwarms);
  }
  if (map.roads !== undefined && sim.terrain !== undefined)
    systems.seedMapRoads(sim.world, sim.terrain, map.roads);
  for (const row of script.permissions ?? []) components.setMapPermission(sim.world, row);
  components.seedMapWeather(sim.world, script.weather ?? []);
  for (const row of script.relationFlags ?? []) {
    if (row.kind !== 'hideDetails') components.setDiplomacyLock(sim.world, row.a, row.b, true);
  }
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  for (const row of diplomacy) {
    sim.enqueueSetup({ kind: 'setDiplomacy', from: row.from, to: row.to, state: row.state });
  }
  for (const row of script.tradeAgreements ?? []) sim.enqueueSetup({ kind: 'addTradeAgreement', ...row });
  if (script.customRules !== undefined) sim.enqueueSetup({ kind: 'setCustomRules', ...script.customRules });
  const dropped = diplomacy.filter(
    (r) => !components.isValidPlayer(r.from) || !components.isValidPlayer(r.to),
  ).length;
  if (dropped > 0) {
    diag.warn(
      'content',
      `newWorldSim: ${dropped} authored diplomacy rows name out-of-range player slots and are skipped by the sim`,
    );
  }
  return sim;
}

/**
 * Authored signposts are assembled before tick zero; other placements enqueue in list order. Buildings are
 * forced past the tech and collision gates of the player's interactive placements, as the original loads
 * a scenario map; a house on open water is still refused.
 *
 * The list holds every building and vehicle before any human, which is what lets a settler's authored
 * home, workplace and seat resolve to something standing as it spawns.
 */
export function enqueuePlacements(sim: Simulation, placements: readonly AuthoredPlacement[]): void {
  const terrain = sim.terrain;
  if (placements.some((p) => p.kind === 'signpost') && (sim.tick !== 0 || terrain === undefined)) {
    throw new Error('Authored signposts require pre-tick world assembly on a mapped sim');
  }
  for (const p of placements) {
    if (p.kind === 'signpost') {
      if (terrain === undefined) continue; // the guard above already threw for an authored post
      systems.createSignpost(sim.world, terrain, terrain.nodeAt(p.x, p.y), p.owner);
      continue;
    }
    if (p.kind === 'animal') {
      sim.enqueueSetup({
        kind: 'spawnAnimalHerd',
        tribe: p.tribe,
        x: p.x,
        y: p.y,
        count: 1,
        ...(p.owner !== undefined ? { owner: p.owner } : {}),
        ...(p.missionId !== undefined ? { missionId: p.missionId } : {}),
        ...(p.flags !== undefined ? { flags: p.flags } : {}),
        ...(p.holdsPlace === true ? { holdsPlace: true } : {}),
      });
      continue;
    }
    if (p.kind === 'vehicle') {
      sim.enqueueSetup({
        kind: 'createVehicle',
        vehicleType: p.typeId,
        x: p.x,
        y: p.y,
        tribe: p.tribe,
        owner: p.owner,
        ...(p.goods !== undefined ? { goods: p.goods } : {}),
        ...(p.missionId !== undefined ? { missionId: p.missionId } : {}),
      });
      continue;
    }
    const own = p.owner !== undefined ? { owner: p.owner } : {};
    if (p.kind === 'building') {
      sim.enqueueSetup({
        kind: 'placeBuilding',
        look: p.look,
        x: p.x,
        y: p.y,
        force: true,
        ...own,
        ...(p.goods !== undefined ? { initialGoods: p.goods } : {}),
        ...(p.missionId !== undefined ? { missionId: p.missionId } : {}),
        ...(p.stage > 0 ? { stage: p.stage } : {}),
        ...(p.conditionPct !== undefined ? { conditionPct: p.conditionPct } : {}),
        ...(p.hitpoints !== undefined ? { hitpoints: p.hitpoints } : {}),
        ...(p.noUpgrade !== undefined ? { noUpgrade: p.noUpgrade } : {}),
        ...(p.noStockLimit !== undefined ? { noStockLimit: p.noStockLimit } : {}),
      });
    } else {
      // A soldier's weapon is among the map's own goods, beside the other slots.
      const equipment = p.equipment;
      const experience =
        p.jobType === undefined ? [] : systems.startingExperience(sim.content, p.jobType, p.experience ?? []);
      sim.enqueueSetup({
        kind: 'spawnSettler',
        // A monster is made of its species alone.
        ...(p.species !== undefined
          ? { species: p.species }
          : p.jobType !== undefined
            ? { jobType: p.jobType }
            : {}),
        ...(p.stage !== undefined ? { stage: p.stage } : {}),
        ...(p.female === true ? { female: true } : {}),
        ...(p.hero !== undefined ? { hero: p.hero } : {}),
        x: p.x,
        y: p.y,
        tribe: p.tribe,
        membership: p.pinned === true ? 'pinned' : 'seat',
        ...own,
        ...(equipment !== undefined ? { equipment } : {}),
        ...(experience.length > 0 ? { experience } : {}),
        ...(p.gatherGood !== undefined ? { gatherGood: p.gatherGood } : {}),
        ...(p.nameStringId !== undefined ? { nameStringId: p.nameStringId } : {}),
        ...(p.paletteRecipes !== undefined ? { paletteRecipes: p.paletteRecipes } : {}),
        ...(p.home !== undefined ? { home: p.home } : {}),
        ...(p.workplace !== undefined ? { workplace: p.workplace } : {}),
        ...(p.vehicle !== undefined ? { vehicle: p.vehicle } : {}),
        ...(p.missionId !== undefined ? { missionId: p.missionId } : {}),
        ...(p.behaviourFlags !== undefined ? { behaviourFlags: p.behaviourFlags } : {}),
        ...(p.hitpoints !== undefined ? { hitpoints: p.hitpoints } : {}),
        ...(p.scalePct !== undefined ? { scalePct: p.scalePct } : {}),
        ...(p.frostBlows === true ? { frostBlows: true } : {}),
      });
    }
  }
}

/**
 * A map's `marry` and `childOfWoman` lines, in source order and after every placement they name.
 * Approximation: the original runs each line where it stands in the file, over the humans placed so far.
 * The corpus repeats every line written before its second spouse's `sethuman` after it, so running them
 * all last weds the same couples.
 */
export function enqueueFamilyLinks(sim: Simulation, links: readonly AuthoredFamilyLink[]): void {
  for (const link of links) {
    if (link.kind === 'marry') {
      sim.enqueueSetup({ kind: 'marryPlaced', woman: nodeOf(link.woman), man: nodeOf(link.man) });
    } else {
      sim.enqueueSetup({ kind: 'parentPlacedChild', child: nodeOf(link.child), woman: nodeOf(link.woman) });
    }
  }
}

function nodeOf(cell: { readonly hx: number; readonly hy: number }): { x: number; y: number } {
  return { x: cell.hx, y: cell.hy };
}
