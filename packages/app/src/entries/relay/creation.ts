import { readMapFiles } from '@open-northland/content/map/documents';
import { lowerMapScript, requireServedContent } from '@open-northland/content/map/loader';
import { MapRefusedError, refusalNamingOf } from '@open-northland/content/map/refusal-text';
import { findMapSource, servedMap } from '@open-northland/content/map-source/index';
import { mapLobbySlots } from '@open-northland/data';
import { validateMap } from '@open-northland/map-format';
import { MAX_ROOM_NAME_LENGTH, type RoomSeatSetup, type RoomSettings } from '@open-northland/net-protocol';
import { floatParam } from '@open-northland/platform/url-params';
import { assertMultiplayerMap } from '@open-northland/world/game/map/multiplayer';
import { mapOptionsParam } from '@open-northland/world/game/match/map-options';
import { sessionRuleOverrides, withMapOreYield } from '@open-northland/world/game/match/session-rules';
import {
  DEFAULT_SESSION_SPEED,
  drawSessionSeed,
  seedParam,
} from '@open-northland/world/game/match/session-url';
import {
  authoredVacantMode,
  offersDifficulty,
  startingDifficulty,
  vacantOffers,
} from '../main-menu/lobby/roster-state.js';

interface RoomCreation {
  readonly settings: RoomSettings;
  readonly seats: readonly RoomSeatSetup[];
}

/** The room a creator opens for a map: its script's roster, with the authored AI seats kept as AI where
 *  the map allows it and every other seat open, and the search's seed, rules and tempo, the ore
 *  richness defaulting to the map's own. A map the game's loader refuses is refused with the reason. */
export async function roomCreation(params: URLSearchParams, mapId: string): Promise<RoomCreation> {
  const served = await servedMap(mapId);
  const [{ files }, { ir, names }] = await Promise.all([
    readMapFiles(mapId, served.fetch, served.editorDocument),
    requireServedContent(),
  ]);
  const checked = validateMap(files, names);
  if (!checked.ok) {
    throw new MapRefusedError(checked, refusalNamingOf(await findMapSource(mapId)));
  }
  const { meta, main } = checked.map;
  const script = lowerMapScript(main.script, ir, {
    texts: main.texts,
    meta,
    room: true,
    mainScript: null,
  }).script;
  assertMultiplayerMap(script);
  const options = mapOptionsParam(params);
  return {
    settings: {
      name: mapId.slice(0, MAX_ROOM_NAME_LENGTH),
      world: { kind: 'map', mapId },
      seed: seedParam(params) ?? drawSessionSeed(),
      rules: withMapOreYield(sessionRuleOverrides(params), meta.listing.roomDefaults),
      ...(options === undefined ? {} : { options }),
      speed: floatParam(params, 'speed', DEFAULT_SESSION_SPEED),
    },
    seats: mapLobbySlots(script).map((slot) => ({
      player: slot.player,
      mode: authoredVacantMode(slot),
      offers: vacantOffers(slot),
      claimable: slot.claimable && !slot.hidden,
      color: slot.colorId,
      authoredTribe: slot.tribeId,
      ...(offersDifficulty(slot) ? { difficulty: startingDifficulty(slot) } : {}),
    })),
  };
}
