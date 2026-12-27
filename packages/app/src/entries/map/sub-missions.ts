import {
  listedMapChanged,
  MapChangedSinceSave,
} from '@open-northland/client-shell/runtime/save-load/map-rules';
import { loadShippedCampaigns } from '@open-northland/content/campaign/shipped';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { loadMapMeta, loadMapScript, loadTerrainMap } from '@open-northland/content/map/loader';
import {
  loadMapSources,
  type MapSource,
  mapFetch,
  servedMap,
} from '@open-northland/content/map-source/index';
import { type LoweredMapScript, mapLobbySlots, SubMapId } from '@open-northland/data';
import { localPlayerOf } from '@open-northland/lockstep';
import { SUB_MAP_CAMPAIGN_ID } from '@open-northland/map-format';
import {
  exportSaveGame,
  type SaveGame,
  type SaveGameHeader,
  type SubMissionTransition,
  savedMissionCounters,
  withMissionCounters,
} from '@open-northland/sim';
import { type SessionMapScript, sessionMapScript } from '@open-northland/world/game/match/seat-tribes';
import { onOffParam } from '@open-northland/world/game/match/session-rules';
import { mapSession, withSubMapParam } from '@open-northland/world/game/match/session-url';
import { sessionWorldOptions } from '@open-northland/world/game/match/session-world';
import {
  buildMapWorld,
  type MapWorldOptions,
  restoreMapWorld,
} from '@open-northland/world/game/world/map-world';
import { campaignForMap } from '../../campaign/catalog.js';
import { relaunchSearch } from '../../view/runtime/save-load/relaunch.js';
import { SCENE_TOKEN_PREFIX, worldTokenOf } from '../../view/runtime/save-load/world-names.js';

type Inputs = Pick<MapWorldOptions, 'ir' | 'content'> & { readonly params: URLSearchParams };

/** The world a transition hands over to: a map, and the sub-map of it, null for its main map. */
export interface SubMissionWorld {
  readonly mapId: string;
  readonly subMapId: SubMapId | null;
}

/** Why a map's sub-mission cannot start: its pair names no sub-map the map lists, or the world it
 *  names already runs, which it would nest inside itself without end. */
export type SubMissionRefusal = 'unlistedSubMap' | 'running';

class SubMissionRefused extends Error {
  constructor(
    readonly reason: SubMissionRefusal,
    detail: string,
  ) {
    super(`Sub-mission refused (${reason}): ${detail}`);
  }
}

/**
 * The maps a sub-mission of `currentMapId` may start: the running campaign's maps when
 * `campaignMapIds` is given, else the other maps of its catalogue entry when it is an installed
 * catalogue map, else the shipped maps, so two packs' campaign ids never collide.
 */
export function subMissionPool(
  sources: readonly MapSource[],
  currentMapId: string | null,
  campaignMapIds?: ReadonlySet<string>,
): readonly MapSource[] {
  if (campaignMapIds !== undefined)
    return sources.filter((source) => campaignMapIds.has(source.entry.id) && !source.stale);
  const key = currentMapId?.toLowerCase();
  const current = sources.find((source) => source.entry.id.toLowerCase() === key);
  const entryId = (current?.catalog ?? current?.local)?.entryId;
  return entryId === undefined
    ? sources.filter((source) => source.catalog === undefined && source.local === undefined)
    : sources.filter((source) => (source.catalog ?? source.local)?.entryId === entryId && !source.stale);
}

/** The world a save header records; throws for one that names no map or a sub-map no id takes. */
function savedWorld(header: SaveGameHeader): SubMissionWorld {
  if (header.mapId === null) throw new Error('Saved mission has no map identity');
  if (header.subMapId === null) return { mapId: header.mapId, subMapId: null };
  const subMapId = SubMapId.safeParse(header.subMapId);
  if (!subMapId.success) throw new Error(`Saved mission names no sub-map: ${header.subMapId}`);
  return { mapId: header.mapId, subMapId: subMapId.data };
}

/** The sub-map at place `position`, from 1, of the map the running world plays. */
async function listedSubMap(current: SaveGame, position: number): Promise<SubMissionWorld> {
  const { mapId } = savedWorld(current.header);
  const listed = (await loadMapMeta(mapId, await mapFetch(mapId)))?.subMaps[position - 1];
  if (listed === undefined)
    throw new SubMissionRefused('unlistedSubMap', `${mapId} lists no sub-map at place ${position}`);
  return { mapId, subMapId: listed.id };
}

/** The one separate map a campaign pair names among the maps the running map may start. */
async function pairedMap(
  current: SaveGame,
  { campaignId, mapId }: Extract<SubMissionTransition, { kind: 'start' }>,
): Promise<SubMissionWorld> {
  const running = current.header.mapId;
  const campaign =
    running === null ? undefined : campaignForMap((await loadShippedCampaigns()).campaigns, running);
  const matches = subMissionPool(
    await loadMapSources(),
    running,
    campaign === undefined ? undefined : new Set(campaign.maps.map((map) => map.id)),
  ).filter(({ entry: { campaign } }) => campaign?.campaignId === campaignId && campaign.missionId === mapId);
  const [match] = matches;
  if (matches.length !== 1 || match === undefined)
    throw new Error(`Sub-mission ${campaignId}/${mapId}: expected one map, found ${matches.length}`);
  return { mapId: match.entry.id, subMapId: null };
}

/** Whether `save`, or a save it continues, plays `world`. */
function runs(save: SaveGame | undefined, world: SubMissionWorld): boolean {
  for (let at = save; at !== undefined; at = at.parent)
    if (worldTokenOf(at.header) === worldTokenOf(world)) return true;
  return false;
}

/** The documents of `world` the world build reads, and the rules fingerprint of the files they come
 *  from; throws when its terrain or script is not there. */
async function worldDocuments(world: SubMissionWorld, ir: NonNullable<Inputs['ir']>) {
  const { fetch, rules: mapRules } = await servedMap(world.mapId);
  const [terrain, source] = await Promise.all([
    loadTerrainMap(world.mapId, fetch, world.subMapId),
    loadMapScript(world.mapId, ir, fetch, world.subMapId),
  ]);
  if (terrain === null || source === null)
    throw new Error(`Mission ${worldTokenOf(world)}: map or script is unavailable`);
  return { map: lowerMapTerrain(terrain, ir), source, mapRules };
}

/** A map's listed rules as a restore and a save export take them. */
function rulesOption(mapRules: string | null): { readonly mapRulesFingerprint?: string } {
  return mapRules === null ? {} : { mapRulesFingerprint: mapRules };
}

/** Restore a map save off to the side, so a broken one is refused before the running world goes, and
 *  one of a map changed since as such. A scene save builds its world from code, with no map content
 *  to check. */
export async function validateSavedMap(inputs: Inputs, save: SaveGame): Promise<void> {
  if (save.header.mapId?.startsWith(SCENE_TOKEN_PREFIX)) return;
  const world = savedWorld(save.header);
  if (inputs.ir === null) throw new Error('Saved map content is unavailable');
  const { map, source, mapRules } = await worldDocuments(world, inputs.ir);
  if (listedMapChanged(save.header, mapRules)) throw new MapChangedSinceSave(worldTokenOf(world));
  restoreMapWorld(
    {
      map,
      entities: source.entities,
      ir: inputs.ir,
      content: inputs.content,
      script: savedScriptWorld(source.script, inputs.ir, save),
      ...rulesOption(mapRules),
    },
    save,
  );
}

/** The script as the relaunch of `save` resolves it: seated by the session its own entry records, since a
 *  chosen nation can rewrite the missions the save's fingerprint names. */
function savedScriptWorld(
  source: LoweredMapScript,
  ir: NonNullable<Inputs['ir']>,
  save: SaveGame,
): SessionMapScript['world'] {
  const search = relaunchSearch(save.header) ?? '';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return sessionMapScript(mapSession(params, mapLobbySlots(source)), source, ir).world;
}

/**
 * The save a transition hands over to. A start of a sub-map, whose pair names the map's own sub-map
 * by its place (`SUB_MAP_CAMPAIGN_ID`), plays it inside the running map; any other pair names a
 * separate map. A start of a world already running is refused, and an end returns to the parent save.
 */
export function mapSubMissionLoader(
  inputs: Inputs,
): (transition: SubMissionTransition, current: SaveGame) => Promise<SaveGame> {
  return async (transition, current) => {
    if (transition.kind === 'end') return returnToParent(inputs, current);
    const target =
      transition.campaignId === SUB_MAP_CAMPAIGN_ID
        ? await listedSubMap(current, transition.mapId)
        : await pairedMap(current, transition);
    if (runs(current, target)) throw new SubMissionRefused('running', `${worldTokenOf(target)} already runs`);
    return freshSubMission(inputs, target, current.header.seed, current);
  };
}

/** The values `from` holds of the first `count` counters, which the worlds of one map share, as `to`
 *  takes them; none between two maps, or where `from` ran no script. */
function sharedValues(from: SaveGame, to: { readonly mapId: string | null }, count = 0): readonly number[] {
  if (from.header.mapId !== to.mapId) return [];
  return savedMissionCounters(from)?.slice(0, count) ?? [];
}

/** The parent `current` froze at its entry, with the counters the two share as `current` leaves them,
 *  checked against its map before the sub-mission goes. */
async function returnToParent(inputs: Inputs, current: SaveGame): Promise<SaveGame> {
  const { ir, content } = inputs;
  const { parent } = current;
  if (parent === undefined) throw new Error('No parent mission to return to');
  if (ir === null) throw new Error('Sub-mission content is unavailable');
  const returned = savedWorld(parent.header);
  const { map, source, mapRules } = await worldDocuments(returned, ir);
  if (listedMapChanged(parent.header, mapRules)) throw new MapChangedSinceSave(worldTokenOf(returned));
  if (relaunchSearch(parent.header) === null) throw new Error('Parent mission cannot be relaunched');
  const script = savedScriptWorld(source.script, ir, parent);
  const shared = sharedValues(current, parent.header, source.script.sharedCounters);
  const handed = withMissionCounters(parent, shared);
  restoreMapWorld({ map, entities: source.entities, script, ir, content, ...rulesOption(mapRules) }, handed);
  return handed;
}

/**
 * The sub-mission `target` as it starts: built from its documents under the page's settings, with
 * `parent`, the mission it was entered from, kept as that entry froze it. The counters the map shares
 * start at the values `parent` holds, so a sub-mission played again starts as its first try did.
 */
export async function freshSubMission(
  inputs: Inputs,
  target: SubMissionWorld,
  seed: number,
  parent: SaveGame,
): Promise<SaveGame> {
  const { ir, content } = inputs;
  if (ir === null) throw new Error('Sub-mission content is unavailable');
  const { map, source, mapRules } = await worldDocuments(target, ir);
  const params = withSubMapParam(inputs.params, target.subMapId);
  for (const key of ['scene', 'center', 'intro']) params.delete(key);
  params.set('map', target.mapId);
  const session = mapSession(params, mapLobbySlots(source.script));
  const seated = sessionMapScript(session, source.script, ir);
  const world = buildMapWorld({
    map,
    entities: source.entities,
    playerRoster: seated.script?.players ?? [],
    specialItems: source.script.specialItems,
    script: seated.world,
    ir,
    content,
    seatTribes: seated.remap,
    ...sessionWorldOptions(session, source.script, seated.world),
    seed,
    missions: onOffParam(params, 'missions'),
    counterStarts: sharedValues(parent, target, source.script.sharedCounters),
    demoOwner: localPlayerOf(session),
  });
  return exportSaveGame(world.sim, {
    mapId: target.mapId,
    ...(target.subMapId === null ? {} : { subMapId: target.subMapId }),
    ...rulesOption(mapRules),
    entry: `?${params}`,
    parent,
  });
}
