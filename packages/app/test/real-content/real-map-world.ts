import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { lowerMapScript } from '@open-northland/content/map/loader';
import {
  type AuthoredJoinRows,
  type ContentSet,
  type LoweredMapScript,
  mapLobbySlots,
} from '@open-northland/data';
import { type GameSession, NO_RULE_OVERRIDES, type SessionRules } from '@open-northland/lockstep';
import {
  type LoweredScript,
  MAP_DOCUMENT_SUFFIXES,
  MetaDocument,
  mapIdOfStem,
  ScriptDocument,
  TextsDocument,
} from '@open-northland/map-format';
import type { SaveGame, Simulation } from '@open-northland/sim';
import { matchParticipants, neverDiesSeats } from '@open-northland/world/game/match/participants';
import { onOffParam } from '@open-northland/world/game/match/session-rules';
import { mapIdParam, mapSession } from '@open-northland/world/game/match/session-url';
import { mapScriptWorld } from '@open-northland/world/game/world/index';
import { buildMapWorld, restoreMapWorld } from '@open-northland/world/game/world/map-world';
import {
  buildMapWorldFromInputs,
  type MapWorldInputs,
} from '@open-northland/world/game/world/map-world-inputs';
import { contentDir, loadContentUnderTest, mapIds, rawIrUnderTest, servedTerrain } from './helpers.js';

/**
 * The one headless build of a REAL decoded map - the `?map=<id>&computer=<seats>&fog=<mode>` world through the
 * entry's own {@link buildMapWorld}, so a scenario run and the browser boot cannot drift. Only the render
 * half is skipped, and `?speed=` with it - speed multiplies the RAF loop, not the sim.
 */

/** Repeatable default for this fixture builder; browser URLs must provide a seed explicitly. */
const MAP_SEED = 7;

export interface RealMapWorldOptions {
  /** The stem of a decoded map under `content/maps/<stem>.json`: its id, or a sub-map's `servedStem`. */
  readonly mapId: string;
  /** Seats to flag as AI players. */
  readonly machineSeats: readonly number[];
  /** Seats people play, on this client or another: the assistant grants a relayed session declares on
   *  every client alike, and the match participants only on a map without a roster. Omitted runs the
   *  observer's world. */
  readonly humanSeats?: readonly number[];
  /** Defaults to 7 for this fixture builder. */
  readonly seed?: number;
  /** Seats the lobby left off the map, as the browser's `?absent=` does. */
  readonly absentSeats?: readonly number[];
  /** A session's rule overrides; omitted leaves the sim's defaults. */
  readonly rules?: SessionRules;
  /** Also spawn the map's berry bushes (the `?map=` entry does; a scenario that ignores food need not). */
  readonly berryBushes?: boolean;
  /** Optional headless override; map scripts run by default. */
  readonly missions?: boolean;
  /** The map's script with a test's edits; omitted reads the map's own sidecar. */
  readonly script?: LoweredMapScript;
}

export interface RealMapWorld {
  readonly sim: Simulation;
  /** The merged content the sim runs on - what a caller passes back into the sim's content read views. */
  readonly content: ContentSet;
  /** The raw fetched-IR document, exactly what the browser flow hands these consumers - callers assert
   *  against real ids (building typeIds, good ids) through it rather than inlining decoded numbers. */
  readonly ir: ContentIr & AuthoredJoinRows;
  /** The map's size in visual CELLS, not the half-cell nodes `sim.terrain` is indexed in. */
  readonly mapCells: { readonly width: number; readonly height: number };
}

export function realMapPath(mapId: string): string {
  return resolve(contentDir(), `maps/${mapId}.terrain.json`);
}

/** The served document of `kind` under `stem`, parsed by `schema`; null when none is served. */
function servedDocument<Document>(
  stem: string,
  kind: keyof typeof MAP_DOCUMENT_SUFFIXES,
  schema: { parse(raw: unknown): Document },
): Document | null {
  const path = resolve(contentDir(), `maps/${stem}${MAP_DOCUMENT_SUFFIXES[kind]}`);
  return existsSync(path) ? schema.parse(JSON.parse(readFileSync(path, 'utf8'))) : null;
}

/** The meta document of map `mapId`, which its sub-maps share; null when none is served. */
export function realMapMeta(mapId: string): MetaDocument | null {
  return servedDocument(mapId, 'meta', MetaDocument);
}

/** The script document served under `stem`, a map's or a sub-map's (`servedStem`), as the game lowers
 *  it over the content under test beside its texts and its map's meta, with its authored units, after
 *  a test's `edit`; null for one that ships none. The browser's `loadMapScript` twin. */
export function realLoweredScript(
  stem: string,
  edit: (document: ScriptDocument) => ScriptDocument = (document) => document,
): LoweredScript | null {
  const served = servedDocument(stem, 'script', ScriptDocument);
  if (served === null) return null;
  const document = edit(served);
  const ir = rawIrUnderTest() as ContentIr;
  const map = mapIdOfStem(stem);
  return lowerMapScript(document, ir, {
    texts: servedDocument(stem, 'texts', TextsDocument),
    meta: realMapMeta(map),
    mainScript: stem === map ? null : servedDocument(map, 'script', ScriptDocument),
  });
}

/** The map's script as the world build reads it, absent for a map that ships none, so the headless
 *  world seeds the same diplomacy rows the entry does. */
export function realMapScript(mapId: string): LoweredMapScript | null {
  return realLoweredScript(mapId)?.script ?? null;
}

/** Every map of the content under test with its lowered script, sorted by map id. Throws on a script
 *  the content does not lower, so a corpus pass cannot skip one. */
export function realLoweredScripts(): readonly (readonly [string, LoweredScript])[] {
  return mapIds().map((mapId) => {
    const lowered = realLoweredScript(mapId);
    if (lowered === null) throw new Error(`${mapId}: the script document does not lower`);
    return [mapId, lowered] as const;
  });
}

/** Build the world. Throws when the map is absent or resolves no authored placements - a run that
 *  silently started on an empty world would report a clean bill of health it never earned. */
export async function realMapWorld(options: RealMapWorldOptions): Promise<RealMapWorld> {
  const { merge } = await loadContentUnderTest();
  const mapPath = realMapPath(options.mapId);
  // Named explicitly: a mistyped map id otherwise surfaces as a bare ENOENT from inside vitest.
  if (!existsSync(mapPath)) throw new Error(`no decoded map at ${mapPath}`);
  const map = servedTerrain(options.mapId);
  const lowered = realLoweredScript(options.mapId);
  const script = options.script ?? lowered?.script ?? null;
  const ir = rawIrUnderTest() as ContentIr & AuthoredJoinRows;
  const humanSeats = options.humanSeats ?? [];
  const missionWorld = mapScriptWorld(script, ir);
  const world = buildMapWorld({
    seed: options.seed ?? MAP_SEED,
    map,
    ...(lowered === null ? {} : { entities: lowered.entities }),
    ir,
    // Only `content` matters here: the real-content override replaces the sandbox build whole, so a
    // footprint overlay would be ignored (see resolveWorldContent).
    content: { content: merge.content },
    machineSeats: options.machineSeats,
    absentSeats: options.absentSeats ?? [],
    playerRoster: script?.players ?? [],
    script: missionWorld,
    missions: options.missions ?? null,
    // Each played seat's assistant and each AI seat's, so a headless run measures an economy that
    // dresses itself like the browser's.
    assistantSeats: [...humanSeats, ...options.machineSeats],
    diplomacy: script?.diplomacy ?? [],
    specialItems: script?.specialItems ?? [],
    // The entry declares the match from the same three inputs. Left out, the headless world would run
    // without the match rules the browser plays under.
    matchParticipants: (
      missionWorld.participants ??
      matchParticipants({
        controlled: humanSeats,
        machineSeats: options.machineSeats,
        neverDies: script === null ? [] : neverDiesSeats(script),
      })
    ).filter((seat) => !options.absentSeats?.includes(seat)),
    ...(options.rules ?? NO_RULE_OVERRIDES),
    berryBushes: options.berryBushes === true,
  });
  if (world.kind !== 'authored') throw new Error(`${options.mapId} resolved no authored placements`);
  return { sim: world.sim, content: merge.content, ir, mapCells: { width: map.width, height: map.height } };
}

/**
 * The world the `?map=` entry builds for `session`, or restores from `save`, through the entry's own
 * world builder. Good display names are left out; they sit outside the sim's state hash.
 */
export async function realMapWorldOfSession(
  mapId: string,
  session: GameSession,
  options: { readonly missions?: boolean | null; readonly save?: SaveGame | null } = {},
): Promise<Pick<RealMapWorld, 'sim' | 'mapCells'>> {
  const { merge } = await loadContentUnderTest();
  const mapPath = realMapPath(mapId);
  if (!existsSync(mapPath)) throw new Error(`no decoded map at ${mapPath}`);
  const map = servedTerrain(mapId);
  const lowered = realLoweredScript(mapId);
  const { sim } = buildMapWorldFromInputs({
    map,
    ir: rawIrUnderTest() as ContentIr,
    script: lowered?.script ?? null,
    entities: lowered?.entities ?? null,
    content: merge.content,
    session,
    missions: options.missions ?? null,
    save: options.save ?? null,
  });
  return { sim, mapCells: { width: map.width, height: map.height } };
}

/** The world the `?map=` entry boots from `search`: the session parsed from the search against the
 *  map's roster. */
export async function realMapSessionWorld(search: string): Promise<Simulation> {
  const params = new URLSearchParams(search);
  const mapId = mapIdParam(params);
  if (mapId === null) throw new Error(`the search names no map: ${search}`);
  const script = realMapScript(mapId);
  const session = mapSession(params, script === null ? [] : mapLobbySlots(script));
  return (await realMapWorldOfSession(mapId, session, { missions: onOffParam(params, 'missions') })).sim;
}

/** Restore a save onto the map it was taken on, through the entry's own restore: what a client does with
 *  a snapshot another client of the same session took. */
export async function restoreRealMapWorld(mapId: string, save: SaveGame): Promise<Simulation> {
  const { merge } = await loadContentUnderTest();
  const mapPath = realMapPath(mapId);
  if (!existsSync(mapPath)) throw new Error(`no decoded map at ${mapPath}`);
  const map = servedTerrain(mapId);
  const ir = rawIrUnderTest() as ContentIr & AuthoredJoinRows;
  const lowered = realLoweredScript(mapId);
  const script = lowered?.script ?? null;
  return restoreMapWorld(
    {
      map,
      ...(lowered === null ? {} : { entities: lowered.entities }),
      ir,
      content: { content: merge.content },
      script: mapScriptWorld(script, ir),
      playerRoster: script?.players ?? [],
    },
    save,
  ).sim;
}

/** What the map entry hands its world builder for a `?map=` search, before any save is staged. */
export async function realMapWorldInputs(search: string): Promise<MapWorldInputs> {
  const params = new URLSearchParams(search);
  const mapId = mapIdParam(params);
  if (mapId === null) throw new Error(`the search names no map: ${search}`);
  const lowered = realLoweredScript(mapId);
  const script = lowered?.script ?? null;
  const { merge } = await loadContentUnderTest();
  return {
    map: servedTerrain(mapId),
    ir: rawIrUnderTest() as ContentIr,
    script,
    entities: lowered?.entities ?? null,
    content: merge.content,
    session: mapSession(params, script === null ? [] : mapLobbySlots(script)),
    missions: null,
    save: null,
  };
}
