import { type RankedRelay, rankedRelayAt } from '@open-northland/data';
import { compareLabels } from '@open-northland/i18n';
import {
  type HallChatLine,
  type OnlinePlayer,
  type PlayerFlag,
  type RemoteRoom,
  type RoomSummary,
  withFlag,
} from '@open-northland/net-protocol';
import type { PingQuality } from '../server/region-mark.js';

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

export interface HallRoom {
  readonly room: RoomSummary;
  /** The official relay the room is on, null for one of this relay. */
  readonly on: Pick<RemoteRoom, 'relay' | 'url'> | null;
}

/** The rooms of `remote` whose relay is one of `official`, each at that relay's address and under its name.
 *  They come from the relay the player is on, which may write any address there. */
export function officialRooms(
  remote: readonly RemoteRoom[],
  official: readonly RankedRelay[],
): readonly RemoteRoom[] {
  return remote.flatMap((one) => {
    const at = rankedRelayAt(official, one.url);
    return at === null ? [] : [{ ...one, relay: at.id, url: at.url }];
  });
}

/** How far back a room stands for its ping. Rooms of one reading stay among each other: a list by the
 *  milliseconds would be one region after another. */
const BY_PING = { good: 0, unknown: 0, fair: 1, poor: 2, silent: 3 } as const satisfies Record<
  PingQuality,
  number
>;

/** A ranked room whose player waits for whoever comes. */
export const waitsForRival = ({ room }: HallRoom): boolean =>
  room.ranked !== undefined && !room.locked && room.state === 'lobby' && room.members.length < room.seats;

/** The rooms a player can still join, and those whose game runs, of every official relay: a player who waits for
 *  a ranked game first, then the nearer, then by the name they show. The id only breaks a tie between alike
 *  names. An ended room, or one nobody is connected to, is left out. */
export function hallRooms(
  rooms: readonly RoomSummary[],
  remote: readonly RemoteRoom[] = [],
  qualityOf: (entry: HallRoom) => PingQuality = () => 'unknown',
): {
  readonly open: readonly HallRoom[];
  readonly running: readonly HallRoom[];
} {
  const compare = compareLabels();
  const rank = (entry: HallRoom): number => (waitsForRival(entry) ? 0 : 1);
  const distance = (entry: HallRoom): number => BY_PING[qualityOf(entry)];
  const sorted = [
    ...rooms.map((room): HallRoom => ({ room, on: null })),
    ...remote.map(({ room, relay, url }): HallRoom => ({ room, on: { relay, url } })),
  ]
    .filter(({ room }) => room.members.length > 0)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        distance(a) - distance(b) ||
        compare(a.room.name, b.room.name) ||
        a.room.id.localeCompare(b.room.id),
    );
  return {
    open: sorted.filter(({ room }) => room.state === 'lobby'),
    running: sorted.filter(({ room }) => room.state === 'running'),
  };
}

/** What the player goes by. */
export interface OwnNames {
  /** On this connection: the name of the account, or that name with a number while another connection has it. */
  readonly nick: string;
  /** The name of the account, which is one person's on every official relay; null where a nick is all there is. */
  readonly account: string | null;
}

/** Whether the player said the line, in whatever region. */
export function isOwnLine({ from }: Pick<HallChatLine, 'from'>, { nick, account }: OwnNames): boolean {
  return from !== null && (from === nick || from === account);
}

/** Where an online player is: in the lobby, in a room that waits, or in a game. */
type PlayerWhereabouts = 'hall' | 'lobby' | 'playing';

/** What stands between a name and the number of another connection under it. */
const NUMBER_MARK = '#';

export interface OnlineRow {
  readonly nick: string;
  /** The nick without the number of another connection. */
  readonly name: string;
  readonly flag?: PlayerFlag;
  readonly self: boolean;
  readonly where: PlayerWhereabouts;
}

/** Everyone online, the player first, then those looking for a game, then by name. An account is listed once, by
 *  its name, wherever it is and however often; a mere nick on another relay is somebody else's. */
export function onlineRows(
  online: readonly OnlinePlayer[],
  rooms: readonly RoomSummary[],
  remote: readonly RemoteRoom[],
  { nick, account }: OwnNames,
): readonly OnlineRow[] {
  const roomKey = (relay: string | undefined, id: string): string => `${relay ?? ''} ${id}`;
  const byKey = new Map([
    ...rooms.map((room) => [roomKey(undefined, room.id), room] as const),
    ...remote.map(({ relay, room }) => [roomKey(relay, room.id), room] as const),
  ]);
  const compare = compareLabels();
  const whereabouts = (player: OnlinePlayer): PlayerWhereabouts => {
    // A decided match is over, so its room is one to wait in, as a lobby is.
    if (player.roomName !== undefined) return 'lobby';
    const room = player.room === null ? undefined : byKey.get(roomKey(player.relay, player.room));
    if (room === undefined) return 'hall';
    return room.state === 'lobby' ? 'lobby' : 'playing';
  };
  const rows = online.map(
    (player): OnlineRow => ({
      nick: player.nick,
      name: player.nick.split(NUMBER_MARK)[0] ?? player.nick,
      ...withFlag(player.flag),
      self:
        account === null
          ? player.relay === undefined && player.nick === nick
          : player.nick === account || player.nick === nick,
      where: whereabouts(player),
    }),
  );
  const rank = (row: OnlineRow): number => (row.self ? 0 : row.where === 'hall' ? 1 : 2);
  return rows.sort((a, b) => rank(a) - rank(b) || compare(a.nick, b.nick));
}

/** A running clock as `h:mm:ss`, or `m:ss` under an hour. */
export function formatPlayed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / MS_PER_SECOND));
  const seconds = total % SECONDS_PER_MINUTE;
  const minutes = Math.floor(total / SECONDS_PER_MINUTE) % MINUTES_PER_HOUR;
  const hours = Math.floor(total / (SECONDS_PER_MINUTE * MINUTES_PER_HOUR));
  const pad = (value: number): string => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}

const MS_PER_DAY = 24 * MINUTES_PER_HOUR * SECONDS_PER_MINUTE * MS_PER_SECOND;

/** The day a chat line was said on, as its divider reads: today and yesterday in words, an older one by its date. */
export function chatDay(at: number, now: number, tag: string): string {
  const midnight = (moment: number): number => new Date(moment).setHours(0, 0, 0, 0);
  // Rounded, for a day of a clock change is an hour longer or shorter.
  const ago = Math.round((midnight(now) - midnight(at)) / MS_PER_DAY);
  if (ago > 1) return new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'long' }).format(at);
  const word = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' }).format(-ago, 'day');
  return `${word.slice(0, 1).toLocaleUpperCase(tag)}${word.slice(1)}`;
}
