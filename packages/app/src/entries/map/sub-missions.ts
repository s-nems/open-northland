import { type MapScript, mapLobbySlots } from '@open-northland/data';
import { localPlayerOf } from '@open-northland/lockstep';
import { exportSaveGame, type SaveGame, type SimEvent } from '@open-northland/sim';
import { campaignForMap, loadCampaigns } from '../../campaign/catalog.js';
import { loadMapScript, loadTerrainMap, lowerMapTerrain } from '../../content/map/loader.js';
import { loadMapSources, type MapSource, mapFetch } from '../../content/map-source/index.js';
import { type SessionMapScript, sessionMapScript } from '../../game/match/seat-tribes.js';
import { onOffParam } from '../../game/match/session-rules.js';
import { mapSession } from '../../game/match/session-url.js';
import { sessionWorldOptions } from '../../game/match/session-world.js';
import { relaunchSearch } from '../../view/runtime/save-load/relaunch.js';
import { SCENE_TOKEN_PREFIX } from '../../view/runtime/save-load/world-names.js';
import { buildMapWorld, type MapWorldOptions, restoreMapWorld } from './world.js';

type Transition = Extract<SimEvent, { kind: 'missionSubMission' }>['transition'];
type Inputs = Pick<MapWorldOptions, 'ir' | 'content'> & { readonly params: URLSearchParams };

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

/** Restore a map save off to the side, so a broken one is refused before the running world goes.
 *  A scene save builds its world from code, with no map content to check. */
export async function validateSavedMap(inputs: Inputs, save: SaveGame): Promise<void> {
  const target = save.header.mapId;
  if (target === null) throw new Error('Saved mission has no map identity');
  if (target.startsWith(SCENE_TOKEN_PREFIX)) return;
  const files = await mapFetch(target);
  if (inputs.ir === null) throw new Error('Saved map content is unavailable');
  const [terrain, source] = await Promise.all([
    loadTerrainMap(target, files),
    loadMapScript(target, inputs.ir, files),
  ]);
  if (terrain === null || source === null) throw new Error('Saved map content is unavailable');
  restoreMapWorld(
    {
      map: lowerMapTerrain(terrain, inputs.ir),
      entities: source.entities,
      ir: inputs.ir,
      content: inputs.content,
      script: savedScriptWorld(source.script, inputs.ir, save),
    },
    save,
  );
}

/** The script as the relaunch of `save` resolves it: seated by the session its own entry records, since a
 *  chosen nation can rewrite the missions the save's fingerprint names. */
function savedScriptWorld(
  source: MapScript,
  ir: NonNullable<Inputs['ir']>,
  save: SaveGame,
): SessionMapScript['world'] {
  const search = relaunchSearch(save.header) ?? '';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return sessionMapScript(mapSession(params, mapLobbySlots(source)), source, ir).world;
}

export function mapSubMissionLoader(
  inputs: Inputs,
): (transition: Transition, current: SaveGame) => Promise<SaveGame> {
  return async (transition, current) => {
    if (transition.kind === 'end') return returnToParent(inputs, current);
    const campaign =
      current.header.mapId === null ? undefined : campaignForMap(await loadCampaigns(), current.header.mapId);
    const matches = subMissionPool(
      await loadMapSources(),
      current.header.mapId,
      campaign === undefined ? undefined : new Set(campaign.maps.map((map) => map.id)),
    ).filter(
      ({ entry: { campaign } }) =>
        campaign?.campaignId === transition.campaignId && campaign.missionId === transition.mapId,
    );
    const match = matches.length === 1 ? matches[0] : undefined;
    if (match === undefined)
      throw new Error(
        `Sub-mission ${transition.campaignId}/${transition.mapId}: expected one map, found ${matches.length}`,
      );
    return freshSubMission(inputs, match.entry.id, current.header.seed, current);
  };
}

/** The parent `current` froze at its entry, checked against its map before the sub-mission goes. */
async function returnToParent(inputs: Inputs, current: SaveGame): Promise<SaveGame> {
  const { ir, content } = inputs;
  const parent = current.parent;
  const target = parent?.header.mapId;
  if (parent === undefined || target === null || target === undefined)
    throw new Error('No parent mission to return to');
  if (ir === null) throw new Error('Sub-mission content is unavailable');
  const { map, entities, source } = await subMissionMap(target, ir);
  if (relaunchSearch(parent.header) === null) throw new Error('Parent mission cannot be relaunched');
  restoreMapWorld({ map, entities, script: savedScriptWorld(source, ir, parent), ir, content }, parent);
  return parent;
}

/**
 * The sub-mission on map `target` as it starts: built from its map under the page's settings,
 * with `parent`, the mission it was entered from, kept as that entry froze it.
 */
export async function freshSubMission(
  inputs: Inputs,
  target: string,
  seed: number,
  parent: SaveGame,
): Promise<SaveGame> {
  const { ir, content } = inputs;
  if (ir === null) throw new Error('Sub-mission content is unavailable');
  const { map, entities, source } = await subMissionMap(target, ir);
  const params = new URLSearchParams(inputs.params);
  for (const key of ['scene', 'center', 'intro']) params.delete(key);
  params.set('map', target);
  const session = mapSession(params, mapLobbySlots(source));
  const seated = sessionMapScript(session, source, ir);
  const world = buildMapWorld({
    map,
    entities,
    playerRoster: seated.script?.players ?? [],
    specialItems: source.specialItems,
    script: seated.world,
    ir,
    content,
    seatTribes: seated.remap,
    ...sessionWorldOptions(session, source, seated.world),
    seed,
    missions: onOffParam(params, 'missions'),
    demoOwner: localPlayerOf(session),
  });
  return exportSaveGame(world.sim, { mapId: target, entry: `?${params}`, parent });
}

async function subMissionMap(target: string, ir: NonNullable<Inputs['ir']>) {
  const files = await mapFetch(target);
  const [terrain, lowered] = await Promise.all([
    loadTerrainMap(target, files),
    loadMapScript(target, ir, files),
  ]);
  if (terrain === null || lowered === null)
    throw new Error(`Sub-mission ${target}: map or script is unavailable`);
  return { map: lowerMapTerrain(terrain, ir), entities: lowered.entities, source: lowered.script };
}
