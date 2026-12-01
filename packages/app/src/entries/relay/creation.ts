import { mapLobbySlots } from '@open-northland/data';
import { validateMap } from '@open-northland/data/map-format';
import { MAX_ROOM_NAME_LENGTH, type RoomSeatSetup, type RoomSettings } from '@open-northland/net-protocol';
import { loadIr } from '../../content/ir/load.js';
import { readMapFiles } from '../../content/map/documents.js';
import { lowerMapScript, mapContentNamesOf } from '../../content/map/loader.js';
import { MapRefusedError, refusalNaming } from '../../content/map/refusal-text.js';
import { findMapSource, servedMap } from '../../content/map-source/index.js';
import { assertMultiplayerMap } from '../../game/map/multiplayer.js';
import { sessionRuleOverrides, withMapOreYield } from '../../game/match/session-rules.js';
import { DEFAULT_SESSION_SPEED, drawSessionSeed, seedParam } from '../../game/match/session-url.js';
import { messages } from '../../i18n/index.js';
import { floatParam } from '../../view/params.js';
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
  const [{ files }, ir] = await Promise.all([
    readMapFiles(mapId, served.fetch, served.editorDocument),
    loadIr(),
  ]);
  const names = ir === null ? null : mapContentNamesOf(ir);
  if (ir === null || names === null) throw new Error(messages().common.missingContentTitle);
  const checked = validateMap(files, names);
  if (!checked.ok) {
    const source = await findMapSource(mapId);
    throw new MapRefusedError(checked, refusalNaming(source?.entry.players ?? [], source?.editor === true));
  }
  const { meta, main } = checked.map;
  const script = lowerMapScript(main.script, ir, { texts: main.texts, meta }).script;
  assertMultiplayerMap(script);
  return {
    settings: {
      name: mapId.slice(0, MAX_ROOM_NAME_LENGTH),
      world: { kind: 'map', mapId },
      seed: seedParam(params) ?? drawSessionSeed(),
      rules: withMapOreYield(sessionRuleOverrides(params), meta.listing.roomDefaults),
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
