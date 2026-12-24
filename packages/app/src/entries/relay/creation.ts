import { MAX_ROOM_NAME_LENGTH, type RoomSettings } from '@open-northland/net-protocol';
import { floatParam } from '@open-northland/platform/url-params';
import { sessionRuleOverrides } from '@open-northland/world/game/match/session-rules';
import { DEFAULT_SESSION_SPEED, seedParam } from '@open-northland/world/game/match/session-url';
import { type PreparedRoomGame, prepareRoomGame } from '../main-menu/network/creation.js';

/** The room the developer entry opens for a map: what the menu's room starts as, named by the map, with
 *  the search's seed, rules and tempo. */
export async function roomCreation(
  params: URLSearchParams,
  mapId: string,
): Promise<Pick<PreparedRoomGame, 'seats' | 'handle'> & { readonly settings: RoomSettings }> {
  const { seats, handle, settings } = await prepareRoomGame({ kind: 'map', mapId }, params);
  const opened = settings(mapId.slice(0, MAX_ROOM_NAME_LENGTH), sessionRuleOverrides(params));
  return {
    seats,
    handle,
    settings: {
      ...opened,
      seed: seedParam(params) ?? opened.seed,
      speed: floatParam(params, 'speed', DEFAULT_SESSION_SPEED),
    },
  };
}
