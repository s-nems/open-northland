import type { RoomSummary } from '../messages.js';
import type { OfficialVisit } from './bodies.js';

/** What both ends of the link do alike with the lobby of a relay. */

/** `rooms`, or `most` of them: those nobody can come into are left out first. */
export function fittingRooms<Room>(
  rooms: readonly Room[],
  most: number,
  summaryOf: (room: Room) => RoomSummary,
): readonly Room[] {
  if (rooms.length <= most) return rooms;
  const open = (room: Room): boolean => isOpen(summaryOf(room));
  return [...rooms.filter(open), ...rooms.filter((room) => !open(room))].slice(0, most);
}

/** An ordinary lobby always has a place to watch from, a ranked one has none. */
function isOpen({ state, ranked, members, seats }: RoomSummary): boolean {
  return state === 'lobby' && (ranked === undefined || members.length < seats);
}

/** The room `ms` later, as far as nobody touched it: its clock has run on. */
export function roomLater(room: RoomSummary, ms: number): RoomSummary {
  return room.playedMs === null ? room : { ...room, playedMs: room.playedMs + ms };
}

/** Each person's last visit, the newest first. */
export function lastVisits(visits: readonly OfficialVisit[]): readonly OfficialVisit[] {
  const accounts = new Set<string>();
  const nicks = new Set<string>();
  return [...visits]
    .sort((a, b) => b.at - a.at)
    .filter(({ account, nick }) => {
      if (nicks.has(nick) || (account !== undefined && accounts.has(account))) return false;
      nicks.add(nick);
      if (account !== undefined) accounts.add(account);
      return true;
    });
}
