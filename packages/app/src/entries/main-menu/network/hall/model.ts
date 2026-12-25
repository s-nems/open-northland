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
const HOURS_PER_DAY = 24;
const MS_PER_MINUTE = MS_PER_SECOND * SECONDS_PER_MINUTE;
const MS_PER_HOUR = MS_PER_MINUTE * MINUTES_PER_HOUR;
const MS_PER_DAY = MS_PER_HOUR * HOURS_PER_DAY;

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

/** The rooms a player can still join, and those whose game runs, of every official relay: the ranked ones
 *  first, among them the nearer, then by the name they show. The id only breaks a tie between alike names.
 *  An ended room, or one nobody is connected to, is left out. */
export function hallRooms(
  rooms: readonly RoomSummary[],
  remote: readonly RemoteRoom[] = [],
  qualityOf: (entry: HallRoom) => PingQuality = () => 'unknown',
): {
  readonly open: readonly HallRoom[];
  readonly running: readonly HallRoom[];
} {
  const compare = compareLabels();
  const rank = ({ room }: HallRoom): number => (room.ranked === undefined ? 1 : 0);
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

/** Where an online player is, as the players list words it. */
export type PlayerWhereabouts =
  { readonly kind: 'hall' } | { readonly kind: 'lobby' | 'playing'; readonly room: string };

export interface OnlineRow {
  readonly nick: string;
  readonly flag?: PlayerFlag;
  readonly self: boolean;
  /** The other official relay they are on, null for this one. */
  readonly relay: string | null;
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
    if (player.roomName !== undefined) return { kind: 'lobby', room: player.roomName };
    const room = player.room === null ? undefined : byKey.get(roomKey(player.relay, player.room));
    if (room === undefined) return { kind: 'hall' };
    return { kind: room.state === 'lobby' ? 'lobby' : 'playing', room: room.name };
  };
  const rows = online.map(
    (player): OnlineRow => ({
      nick: player.nick,
      ...withFlag(player.flag),
      self:
        account === null
          ? player.relay === undefined && player.nick === nick
          : player.nick === account || player.nick === nick,
      relay: player.relay ?? null,
      where: whereabouts(player),
    }),
  );
  const rank = (row: OnlineRow): number => (row.self ? 0 : row.where.kind === 'hall' ? 1 : 2);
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

const relativeFormats = new Map<string, Intl.RelativeTimeFormat>();

/** How long ago `at` was, in the largest whole unit; null under a minute, which reads as "just now". */
export function formatAgo(at: number, now: number, tag: string): string | null {
  const elapsed = Math.max(0, now - at);
  if (elapsed < MS_PER_MINUTE) return null;
  let format = relativeFormats.get(tag);
  if (format === undefined) {
    format = new Intl.RelativeTimeFormat(tag, { numeric: 'auto', style: 'long' });
    relativeFormats.set(tag, format);
  }
  if (elapsed < MS_PER_HOUR) return format.format(-Math.floor(elapsed / MS_PER_MINUTE), 'minute');
  if (elapsed < MS_PER_DAY) return format.format(-Math.floor(elapsed / MS_PER_HOUR), 'hour');
  return format.format(-Math.floor(elapsed / MS_PER_DAY), 'day');
}

const stampFormats = new Map<string, Intl.DateTimeFormat>();

/** A chat line's time: the clock alone for today's, the day and the clock for an older one. */
export function formatChatStamp(at: number, now: number, tag: string): string {
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  const key = `${tag}:${sameDay}`;
  let format = stampFormats.get(key);
  if (format === undefined) {
    format = new Intl.DateTimeFormat(
      tag,
      sameDay
        ? { hour: '2-digit', minute: '2-digit' }
        : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
    );
    stampFormats.set(key, format);
  }
  return format.format(at);
}
