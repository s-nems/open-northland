import { localizedMapText } from '@open-northland/content/map/strings';
import type { MapText } from '@open-northland/data';
import { currentLocale, type Locale, sceneCopy } from '@open-northland/i18n';
import type { SessionWorld } from '@open-northland/lockstep';
import { type MetaDocument, mapVersion } from '@open-northland/map-format';
import { parseNick, parseRoomMapVersion, type RoomMapVersion } from '@open-northland/net-protocol';

export { relayAddress } from '../../../net/address.js';

/** The relay's own rule for a nick, so the menu refuses exactly what `hello` would. */
export function validNetworkNick(nick: string): boolean {
  try {
    parseNick(nick, 'nick');
    return true;
  } catch {
    return false;
  }
}

/** The version a room announces for the creator's copy; undefined for a map without one, or with a
 *  label the relay would refuse, which must not cost the room. */
export function announcedMapVersion(meta: Pick<MetaDocument, 'identity'> | null): RoomMapVersion | undefined {
  const version = meta === null ? undefined : mapVersion(meta);
  if (version === undefined) return undefined;
  try {
    return parseRoomMapVersion(version, 'mapVersion');
  } catch {
    return undefined;
  }
}

/** Esc inside a line the player is still writing clears the line; only an idle field or the screen
 *  itself lets it leave the room. */
export function escapeLeavesRoom(target: EventTarget | null): boolean {
  if (target === null || !('tagName' in target) || !('value' in target)) return true;
  const field = target as { readonly tagName: unknown; readonly value: unknown };
  const editable = field.tagName === 'INPUT' || field.tagName === 'TEXTAREA';
  return !(editable && typeof field.value === 'string' && field.value !== '');
}

/** A room's world as the player reads it: the map's or scene's title in `lang`, else its id. */
export function worldTitle(
  world: SessionWorld,
  mapNames: ReadonlyMap<string, MapText | undefined>,
  lang: Locale = currentLocale(),
): string {
  if (world.kind === 'scene') return sceneCopy(world.sceneId, lang)?.title ?? world.sceneId;
  return localizedMapText(mapNames.get(world.mapId), lang) ?? world.mapId;
}
