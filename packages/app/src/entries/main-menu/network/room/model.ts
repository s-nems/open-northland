import { mapVersionText } from '@open-northland/content/map/version-text';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { isCivilizationTribe } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import type { SavedSessionMetadata } from '@open-northland/lockstep';
import {
  compatibilityIssues,
  type RoomMapVersion,
  type RoomSeatView,
  type RoomView,
} from '@open-northland/net-protocol';

export function roomPermissions(room: RoomView, nick: string, connected: boolean) {
  const self = room.members.find((member) => member.nick === nick);
  const inProgress = room.state !== 'lobby';
  const interactive = connected && !inProgress && self !== undefined;
  const creator = interactive && room.creator === nick;
  const issues = compatibilityIssues(room.members, room.creator, room.settings.initialSave);
  const ready = room.seats.find((seat) => seat.player === self?.seat)?.ready ?? false;
  /** Who still has to be back or to get ready, but the creator, who says so by starting. */
  const awaited = room.members
    .filter(
      (member) =>
        !member.connected ||
        (member.seat !== null &&
          member.nick !== room.creator &&
          !room.seats.some((seat) => seat.player === member.seat && seat.ready)),
    )
    .map((member) => member.nick);
  return {
    interactive,
    canRejoin: inProgress && connected && self !== undefined,
    creator,
    canSetupSeats: creator && room.settings.initialSave === undefined,
    self,
    ready,
    awaited,
    issues,
    canReady: interactive && self.seat !== null && (ready || issues.length === 0),
    canStart: creator && awaited.length === 0 && issues.length === 0,
  };
}

/** The seat a player who sits down gets; null where none is free. */
export function freeSeat(room: Pick<RoomView, 'seats'>): number | null {
  return room.seats.find(({ claimable, nick }) => claimable && nick === null)?.player ?? null;
}

/** The seat for a player who has just come to play: none in a room from a save, where they choose whom to be. */
export function seatOnArrival(room: RoomView, nick: string): number | null {
  const self = room.members.find((member) => member.nick === nick);
  const comes =
    room.state === 'lobby' && room.ranked === undefined && room.settings.initialSave === undefined;
  return comes && self?.seat === null ? freeSeat(room) : null;
}

export function canClaimSeat(room: RoomView, seat: RoomSeatView, nick: string, connected: boolean): boolean {
  return roomPermissions(room, nick, connected).interactive && seat.claimable && seat.nick === null;
}

/** The map's civilization for a seat that may play another; null for a seat without one, such as a
 *  monster's. */
export function seatCivilization(seat: Pick<RoomSeatView, 'authoredTribe'>): number | null {
  return seat.authoredTribe !== undefined && isCivilizationTribe(seat.authoredTribe)
    ? seat.authoredTribe
    : null;
}

/** The creator chooses any seat's colour and civilization and a seated member its own, as the relay
 *  allows; a saved world's choices stand. */
export function canSetSeatLook(
  room: RoomView,
  seat: RoomSeatView,
  nick: string,
  connected: boolean,
): boolean {
  const permissions = roomPermissions(room, nick, connected);
  if (!permissions.interactive || room.settings.initialSave !== undefined) return false;
  return permissions.creator || (seat.nick !== null && seat.nick === nick);
}

export function savedSeatHint(metadata: SavedSessionMetadata | null, player: number, nick: string) {
  const saved = metadata?.roster.find((seat) => seat.player === player);
  if (saved?.nick == null) return null;
  return { nick: saved.nick, recommended: saved.nick === nick };
}

/** The room's map as its card shows it: with the creator's version in place of the local copy's,
 *  so every member reads the version the room plays, and none when the creator's copy has none. */
export function roomMapItem(item: MapSelectItem, announced: RoomMapVersion | undefined): MapSelectItem {
  const { version: _local, ...rest } = item;
  return announced === undefined ? rest : { ...rest, version: announced };
}

/** The room's map title with the creator's version beside it, for members with or without the map. */
export function roomMapTitle(title: string, announced: RoomMapVersion | undefined): string {
  if (announced === undefined) return title;
  return `${title} ${mapVersionText(announced, messages().mainMenu.mapSelect.versionChanged)}`;
}
