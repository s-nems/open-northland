import {
  type AccountId,
  fittingRooms,
  type HallChatLine,
  MAX_OFFICIAL_MEMBERS,
  MAX_OFFICIAL_ROOMS,
  type OfficialChatLine,
  type OfficialName,
  type OfficialPlayer,
  type OfficialPlayers,
  type PlayerFlag,
  type RecentPlayer,
  type RemoteChatLine,
  type RoomSummary,
  roomLater,
  type ServerMessage,
  type TicketAccount,
  withFlag,
} from '@open-northland/net-protocol';
import type { RankedDesk } from '../ranked/desk.js';
import type { Room } from '../room/room.js';
import { Hall, type Renaming, shown, type Visitor } from './hall.js';
import { EMPTY_LOBBY, Presence, type RemoteLobby } from './presence.js';
import type { HallRecord } from './record.js';

/** How often clients outside a room hear what changed in the room list and among who is online. */
export const HALL_REFRESH_MS = 1000;
/** The same for each player online, where that is longer: everybody gets the whole list, so at one pace the
 *  traffic would grow with the square of the players. 400 of them take 13 Mbit/s so, and 51 without. */
export const HALL_REFRESH_PER_PLAYER_MS = 10;
/** Players arriving in the hall are served together at most this often, whatever brings them there. */
export const HALL_ARRIVAL_MS = 100;
/** A connection shorter than this leaves no trace in the hall's recent players. */
export const SEEN_AFTER_MS = 15_000;
const MS_PER_MINUTE = 60_000;

export interface HallOptions {
  /** The hall's chat and recent players as the host kept them before a restart. */
  readonly hall?: HallRecord | null;
  /** The hall has something new for the host to keep; `HallBoard.record` reads it. */
  readonly hallChanged?: () => void;
  /** A line was said in the hall here, or its speaker proved the account it was said under, for the host to
   *  take to the other official relays. */
  readonly hallSaid?: (line: OfficialChatLine) => void;
}

/** What a client last heard of the hall. It keeps all of it across its visits to rooms, so a return replays
 *  only what changed. */
export class HallHeard {
  /** It heard the whole hall since it last arrived outside a room. */
  synced = false;
  roomsKey = '';
  onlineKey = '';
  recentKey = '';
  /** How many lines of the chat (`Hall.said`); null for one who has yet to hear the whole of it. */
  said: number | null = null;
}

/** A connection as the hall sees it. */
export interface HallClient {
  readonly connection: { send(message: ServerMessage): void };
  /** Null until it introduced itself: the hall is not for it yet. */
  readonly token: string | null;
  /** As in `Visitor`. */
  readonly by: string;
  readonly nick: string;
  readonly account: TicketAccount | null;
  readonly flag: PlayerFlag | undefined;
  readonly room: Room | null;
  readonly onlineSince: number;
  readonly hallHeard: HallHeard;
}

/** What the relay tells the clients outside its rooms: the rooms and players here and on the other official
 *  relays, and the chat. */
export class HallBoard {
  private readonly hall: Hall;
  private readonly handOn: (line: OfficialChatLine) => void;
  private readonly presence: Presence;
  /** What the host last heard of the other official relays, and when. */
  private remote: RemoteLobby = EMPTY_LOBBY;
  private remoteAt = 0;
  private nextRefreshAt = 0;
  private nextArrivalAt = 0;

  /** `clients` and `rooms` are the relay's own, as they are at any moment; `official` as in `Presence`. */
  constructor(
    private readonly clients: Iterable<HallClient>,
    private readonly rooms: ReadonlyMap<string, Room>,
    private readonly rankedDesk: Pick<RankedDesk, 'open'>,
    /** Monotonic milliseconds. */
    private readonly now: () => number,
    private readonly wallClock: () => number,
    options: HallOptions,
    official: boolean,
  ) {
    this.hall = new Hall(options.hall ?? null, options.hallChanged ?? (() => undefined));
    this.handOn = options.hallSaid ?? (() => undefined);
    this.presence = new Presence(official);
  }

  /** The hall as the host should keep it across a restart. */
  record(): HallRecord {
    const now = this.now();
    const stayed: Visitor[] = [];
    for (const client of this.clients)
      if (client.token !== null && hasStayed(client, now)) stayed.push(visitorOf(client));
    return this.hall.record(stayed, this.wallClock());
  }

  /** The client's connection is gone. */
  left(client: HallClient): void {
    if (hasStayed(client, this.now())) this.hall.saw(visitorOf(client), this.wallClock());
  }

  /** Whether anybody is outside a room, where the hall is on their screen. */
  get occupied(): boolean {
    return [...this.clients].some((client) => client.token !== null && client.room === null);
  }

  /** What the other official relays show of this one: the rooms its hall lists and its players. */
  ownLobby(): { readonly rooms: readonly RoomSummary[]; readonly players: OfficialPlayers } {
    const rooms = fittingRooms(this.listedRooms(), MAX_OFFICIAL_ROOMS, (room) => room);
    return {
      rooms: rooms.map((room) => ({ ...room, members: room.members.slice(0, MAX_OFFICIAL_MEMBERS) })),
      players: this.hall.players(this.onlinePlayers(rooms), this.wallClock()),
    };
  }

  /** The rooms and players of the other official relays, all of them; the hall hears of a change as of its
   *  own. */
  showRemote(lobby: RemoteLobby): void {
    this.remote = lobby;
    this.remoteAt = this.now();
  }

  /** The client says a line in the hall. */
  say({ by, nick, flag }: HallClient, text: string): void {
    const line = this.hall.say(by, nick, text, this.wallClock(), flag);
    this.tell([shown(line)]);
    this.handOn(line);
  }

  /** Lines said in the halls of the other official relays, oldest first; those already heard change nothing. */
  hear(lines: readonly RemoteChatLine[]): void {
    const fresh = this.hall.hear(lines);
    if (fresh !== null) this.tell(fresh);
    else this.replay();
  }

  /** The client proved an account: what it said here under the account's name is the account's. */
  prove(by: string, account: AccountId, name: string): void {
    for (const line of this.hall.prove(by, account, name)) this.handOn(line);
  }

  /** What accounts are called today. Returns the players here whose account has another name. */
  learn(names: readonly OfficialName[]): Renaming['players'] {
    const { chat, players } = this.hall.learn(names);
    if (chat) this.replay();
    return players;
  }

  /** The accounts whose names the hall here holds. */
  accounts(): readonly AccountId[] {
    return this.hall.accounts();
  }

  /** The kept lines said in the hall here, oldest first. */
  ownLines(): readonly OfficialChatLine[] {
    return this.hall.ownLines(this.wallClock());
  }

  roomsMessage(): Extract<ServerMessage, { kind: 'rooms' }> {
    const age = this.now() - this.remoteAt;
    const remote = this.remote.rooms.map((entry) => ({ ...entry, room: roomLater(entry.room, age) }));
    return {
      kind: 'rooms',
      rooms: this.listedRooms(),
      ...(this.rankedDesk.open ? { ranked: true } : {}),
      ...(remote.length === 0 ? {} : { remote }),
    };
  }

  /** Clients outside a room hear the hall: what changed since they last heard it on arriving there,
   *  then each change to the room list or to who is online at most once per `HALL_REFRESH_MS`, or less often in
   *  a crowd. Returns whether such a refresh was due. */
  poll(): boolean {
    const now = this.now();
    const listeners: HallClient[] = [];
    let arriving = false;
    for (const client of this.clients) {
      if (client.token === null || client.room !== null) continue;
      listeners.push(client);
      if (!client.hallHeard.synced) arriving = true;
    }
    const refresh = now >= this.nextRefreshAt && listeners.length > 0;
    const arrive = arriving && now >= this.nextArrivalAt;
    if (!refresh && !arrive) return false;
    if (arrive) this.nextArrivalAt = now + HALL_ARRIVAL_MS;
    const rooms = this.roomsMessage();
    const players = this.hall.players(this.onlinePlayers(rooms.rooms), this.wallClock());
    const presence = this.presence.message(players, this.remote, now);
    if (refresh) {
      const crowdMs = presence.online.length * HALL_REFRESH_PER_PLAYER_MS;
      this.nextRefreshAt = now + Math.max(HALL_REFRESH_MS, crowdMs);
    }
    const { recent, ...withoutRecent } = presence;
    const { remote = [] } = rooms;
    const roomsKey = JSON.stringify([
      rooms.rooms.map(roomListing),
      rooms.ranked,
      remote.map((entry) => ({ ...entry, room: roomListing(entry.room) })),
    ]);
    const onlineKey = JSON.stringify(presence.online);
    const recentKey = JSON.stringify(recent.map(visitListing));
    for (const { connection, hallHeard: heard } of listeners) {
      if (heard.synced ? !refresh : !arrive) continue;
      // An arrival also hears running clocks afresh: a pause or a speed change shows only in `playedMs`.
      const clocks =
        !heard.synced &&
        [...rooms.rooms, ...remote.map(({ room }) => room)].some(({ playedMs }) => playedMs !== null);
      if (heard.roomsKey !== roomsKey || clocks) connection.send(rooms);
      const knowsRecent = heard.recentKey === recentKey;
      if (heard.onlineKey !== onlineKey || !knowsRecent)
        connection.send(knowsRecent ? withoutRecent : presence);
      heard.roomsKey = roomsKey;
      heard.onlineKey = onlineKey;
      heard.recentKey = recentKey;
      if (heard.synced) continue;
      const history = this.hall.history(this.wallClock(), heard.said);
      if (history.replaces || history.lines.length > 0) connection.send(history);
      heard.said = this.hall.said;
      heard.synced = true;
    }
    return refresh;
  }

  /** Send the chat's newest lines to everybody who has heard it up to them. */
  private tell(lines: readonly HallChatLine[]): void {
    const messages = lines.map((line): ServerMessage => ({ kind: 'hallChat', ...line }));
    for (const { token, room, connection, hallHeard: heard } of this.clients) {
      if (token === null || room !== null || !heard.synced) continue;
      for (const message of messages) connection.send(message);
      heard.said = this.hall.said;
    }
  }

  /** What anybody heard of the chat is no longer how it reads: the next poll greets everybody as an arrival,
   *  with the whole of it. */
  private replay(): void {
    for (const { hallHeard: heard } of this.clients) {
      heard.synced = false;
      heard.said = null;
    }
  }

  /** The rooms the hall lists: not one whose ranked match is decided, where nobody plays and nobody can come in. */
  private listedRooms(): RoomSummary[] {
    const now = this.now();
    const listed = [...this.rooms.values()].filter((room) => room.ranked?.decided !== true);
    return listed.map((room) => room.summary(now));
  }

  /** Every introduced connection, by its account's name or else its nick, and the room it is in; `listed` are the
   *  rooms told of beside. */
  private onlinePlayers(listed: readonly RoomSummary[]): OfficialPlayer[] {
    const known = new Set(listed.map(({ id }) => id));
    const online: OfficialPlayer[] = [];
    for (const { token, nick, account, flag, room } of this.clients) {
      if (token === null) continue;
      online.push({
        ...(account === null ? { nick } : { nick: account.name, account: account.account }),
        ...withFlag(flag),
        room: room?.id ?? null,
        ...(room === null || known.has(room.id) ? {} : { roomName: room.name }),
      });
    }
    return online;
  }
}

function hasStayed({ onlineSince }: HallClient, now: number): boolean {
  return now - onlineSince >= SEEN_AFTER_MS;
}

function visitorOf({ by, nick, account }: HallClient): Visitor {
  return { by, nick: account === null ? nick : null };
}

/** A room summary as a change to the list: a running clock's advance is no change. */
function roomListing(summary: RoomSummary): unknown {
  return { ...summary, playedMs: summary.playedMs !== null };
}

/** A visit as a change to the list. The times of another relay's visits move a little whenever the relays correct
 *  their clocks by the accounts server's, and a player reads them in minutes. */
function visitListing({ nick, at }: RecentPlayer): unknown {
  return [nick, Math.round(at / MS_PER_MINUTE)];
}
