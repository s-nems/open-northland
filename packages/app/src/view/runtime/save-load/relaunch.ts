import { formatSearch } from '@open-northland/platform/url-params';
import { mapIdParam, subMapIdParam, withSubMapParam } from '@open-northland/world/game/match/session-url';
import { type SavedWorld, SCENE_TOKEN_PREFIX, worldTokenOf } from './world-names.js';

/** The world token a launch search selects, as {@link worldTokenOf} names a save header's world. */
function searchWorldToken(search: URLSearchParams): string | null {
  const scene = search.get('scene');
  if (scene !== null) return `${SCENE_TOKEN_PREFIX}${scene}`;
  return worldTokenOf({ mapId: mapIdParam(search), subMapId: subMapIdParam(search) });
}

/**
 * The search that relaunches a save's session: its recorded entry when that selects the save's own
 * world, else one rebuilt from the world alone (an entry naming another world), which loses the seat
 * but boots the world the save actually holds. Null when it names no world.
 */
export function relaunchSearch(header: SavedWorld & { readonly entry: string | null }): string | null {
  const world = worldTokenOf(header);
  if (header.entry !== null) {
    const recorded = new URLSearchParams(header.entry.startsWith('?') ? header.entry.slice(1) : header.entry);
    if (searchWorldToken(recorded) === world) return header.entry;
  }
  if (header.mapId === null) return null;
  if (header.mapId.startsWith(SCENE_TOKEN_PREFIX))
    return `?scene=${encodeURIComponent(header.mapId.slice(SCENE_TOKEN_PREFIX.length))}`;
  return formatSearch(withSubMapParam(new URLSearchParams({ map: header.mapId }), header.subMapId));
}
