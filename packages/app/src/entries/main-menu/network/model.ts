import { localizedMapText } from '@open-northland/content/map/strings';
import { readVerifiedMapDocuments, type VerifiedMapDocuments } from '@open-northland/content/transfer/index';
import type { MapText } from '@open-northland/data';
import { currentLocale, messages, sceneCopy } from '@open-northland/i18n';
import type { SessionWorld } from '@open-northland/lockstep';
import { type MetaDocument, mapVersion } from '@open-northland/map-format';
import {
  parseNick,
  parseRoomMapVersion,
  type RelayReasonCode,
  type RoomMapVersion,
  type RoomView,
  type ServerMessage,
  UNDRAWN_MAP_ID,
} from '@open-northland/net-protocol';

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

/** A map's id as a name, for a map whose title is not known here: `bogata_kotlina` reads "Bogata Kotlina". */
export function nameFromMapId(id: string): string {
  const words = id.split(/[\s_-]+/).filter((word) => word !== '');
  return words.map((word) => `${word.slice(0, 1).toLocaleUpperCase()}${word.slice(1)}`).join(' ') || id;
}

/** A room's world as the player reads it: the map's or scene's title in the menu's language. A map no list
 *  names, fetched for the room alone, is named by its own files, and until they come by its id. */
export function worldTitle(
  world: SessionWorld,
  mapNames: ReadonlyMap<string, MapText | undefined>,
  fetched: VerifiedMapDocuments | null = null,
): string {
  if (world.kind === 'scene') return sceneCopy(world.sceneId)?.title ?? world.sceneId;
  if (world.mapId === UNDRAWN_MAP_ID) return messages().networkRanked.mapVeto;
  const own = fetched?.mapId === world.mapId ? readVerifiedMapDocuments(fetched).meta?.title : undefined;
  return localizedMapText(mapNames.get(world.mapId) ?? own, currentLocale()) ?? nameFromMapId(world.mapId);
}

type Refusal = Pick<Extract<ServerMessage, { kind: 'rejected' }>, 'of' | 'reason'>;

/** What a request made for the map before the last change is refused with, by request. The room's own
 *  controls never ask for any of it on the map they show. A member asks for a save as soon as the room
 *  takes it, before the creator's upload, which then reaches everyone unasked. */
const OVERTAKEN: { readonly [Of in Refusal['of']]?: readonly RelayReasonCode[] } = {
  blob: ['notFromSave', 'initialSaveTickMismatch', 'initialSaveFingerprintMismatch'],
  requestInitialSave: ['notFromSave', 'initialSaveMissing'],
  requestMap: ['mapDeliveryOff'],
  claimSeat: ['noSeat', 'seatNotClaimable'],
  moveMember: ['noSeat', 'seatNotClaimable'],
  setSeat: [
    'noSeat',
    'savedSeatsFixed',
    'seatModeUnavailable',
    'seatTribeUnavailable',
    'seatDifficultyUnavailable',
  ],
  setReady: ['incompatible', 'initialSaveMissing', 'seatRequired'],
};

/** Whether a refusal answers a request the last map change overtook on its way: the player asked for
 *  nothing wrong, and the room already shows what became of it. */
export function overtakenRefusal(room: Pick<RoomView, 'mapRevision'>, { of, reason }: Refusal): boolean {
  return room.mapRevision > 0 && OVERTAKEN[of]?.includes(reason.code) === true;
}
