import { createHash, randomBytes } from 'node:crypto';
import {
  type AccountId,
  fittingRooms,
  lastVisits,
  MAX_HALL_CHAT_LINES,
  MAX_ONLINE_PLAYERS,
  MAX_RECENT_PLAYERS,
  MAX_REMOTE_ROOMS,
  type OfficialChatLine,
  type OfficialPlayer,
  type OfficialSyncAnswer,
  type OfficialSyncRequest,
  type OfficialVisit,
  type RemotePlayers,
  type RoomSummary,
  roomLater,
  type ToldPlayers,
} from '@open-northland/net-protocol';
import { type Budget, RateLimiter } from '../../http/rate-limiter.js';
import type { OfficialRelay } from './relays.js';

/** A quiet relay speaks every 15 seconds, so three missed ones mean it is away. */
export const RELAY_AWAY_MS = 45_000;
const MINUTE_MS = 60_000;
/** New lines a relay may bring in a minute; a hall's own allowances keep an honest one far below. */
const LINES_A_MINUTE = 120;
/** What one relay may add to everybody's hall: all it kept, after a restart of the server, and new lines. */
const HALL_LINES: Budget = {
  name: 'hall',
  amount: MAX_HALL_CHAT_LINES + LINES_A_MINUTE,
  windowMs: MINUTE_MS,
};
const RUN_ID_BYTES = 6;

/** What a relay said last. */
interface Heard {
  readonly rooms: readonly RoomSummary[];
  /** Null until it told them to this run of the server. */
  readonly players: ToldPlayers | null;
  readonly at: number;
}

interface KeptLine {
  /** Counts the lines as they came, which is not the order they were said in. */
  readonly number: number;
  readonly relay: string;
  readonly line: OfficialChatLine;
}

/**
 * What the official relays tell each other: their rooms, their players and the lines said in their halls. It
 * is in memory only: every relay keeps its own for itself and brings them again after a restart of the server.
 */
export class RelayExchange {
  private readonly heard = new Map<string, Heard>();
  /** By the time they were said. */
  private lines: readonly KeptLine[] = [];
  private nextNumber = 0;
  /** Tells the cursors of this run from another's, whose line numbers mean nothing here. */
  private readonly run = randomBytes(RUN_ID_BYTES).toString('hex');
  private readonly limiter: RateLimiter;
  private readonly startedAt: number;

  constructor(
    private readonly relays: readonly OfficialRelay[],
    /** A clock that never goes back, in milliseconds. */
    private readonly now: () => number,
    /** Epoch milliseconds, the clock of the times in a sync. */
    private readonly wallClock: () => number,
    /** What an account is called today: null for a deleted one, undefined for an id nobody ever had. */
    private readonly nameOf: (account: AccountId) => string | null | undefined,
  ) {
    this.limiter = new RateLimiter(now);
    this.startedAt = now();
  }

  /** Takes in a relay's sync. One that comes again, or after a newer one, does no lasting harm: the lines are
   *  there, the next sync brings the rooms, and `playersHeard` tells the relay whether to bring its players. */
  take(
    { id }: OfficialRelay,
    { rooms, players, chat }: Pick<OfficialSyncRequest, 'rooms' | 'players' | 'chat'>,
  ): void {
    const keyOf = (relay: string, line: OfficialChatLine): string => `${relay} ${line.id}`;
    const lines = new Map(this.lines.map((kept) => [keyOf(kept.relay, kept.line), kept]));
    const before = this.nextNumber;
    const latest = this.wallClock();
    for (const line of chat) {
      const known = lines.get(keyOf(id, line))?.line;
      // A line whose speaker is known by now goes to the other relays once more.
      if (known !== undefined && (known.account !== undefined || line.account === undefined)) continue;
      if (this.limiter.take([{ budget: HALL_LINES, key: id }]) !== null) continue;
      const heard = { ...line, at: Math.min(line.at, latest) };
      lines.set(keyOf(id, line), { number: this.nextNumber++, relay: id, line: heard });
    }
    if (this.nextNumber > before) {
      this.lines = [...lines.values()].sort((a, b) => a.line.at - b.line.at).slice(-MAX_HALL_CHAT_LINES);
    }
    const told = players === null ? (this.heard.get(id)?.players ?? null) : this.known(players, latest);
    this.heard.set(id, { rooms, players: told, at: this.now() });
  }

  /** The lobbies of every other relay that still speaks. `playersHeard` is the revision of the players the
   *  relay has. */
  lobbiesFor(
    { id }: OfficialRelay,
    playersHeard: string | null,
  ): Pick<OfficialSyncAnswer, 'unheard' | 'rooms' | 'players' | 'playersHeard'> {
    const now = this.now();
    const unheard: string[] = [];
    const speaking: (OfficialRelay & Heard & { readonly players: ToldPlayers })[] = [];
    for (const relay of this.relays) {
      if (relay.id === id) continue;
      const heard = this.heard.get(relay.id);
      if (heard === undefined || heard.players === null) {
        if (now - this.startedAt <= RELAY_AWAY_MS) unheard.push(relay.id);
      } else if (now - heard.at <= RELAY_AWAY_MS) {
        speaking.push({ ...relay, ...heard, players: heard.players });
      }
    }
    const rooms = inTurn(
      speaking.map(({ id: relay, url, rooms, at }) =>
        rooms.map((room) => ({ relay, url, room: roomLater(room, now - at) })),
      ),
    );
    const online = inTurn(
      speaking.map(({ id: relay, players }) => players.online.map((player) => ({ ...player, relay }))),
    );
    const players = revised({
      online: online.slice(0, MAX_ONLINE_PLAYERS),
      recent: lastVisits(speaking.flatMap(({ players }) => players.recent)).slice(0, MAX_RECENT_PLAYERS),
    });
    return {
      unheard,
      rooms: fittingRooms(rooms, MAX_REMOTE_ROOMS, ({ room }) => room),
      players: players.revision === playersHeard ? null : players,
      playersHeard: this.heard.get(id)?.players?.revision ?? null,
    };
  }

  /** The other relays' lines that came after `cursor`, all that are kept for one of another run. */
  linesFor(
    { id }: OfficialRelay,
    cursor: string | null,
  ): Pick<OfficialSyncAnswer, 'chat' | 'run' | 'cursor'> {
    const [run, number] = (cursor ?? '').split('.');
    const from = run === this.run && /^\d+$/.test(number ?? '') ? Number(number) : 0;
    return {
      chat: this.lines
        .filter((kept) => kept.number >= from && kept.relay !== id)
        .map(({ line, relay }) => ({ ...this.today(line), relay })),
      run: this.run,
      cursor: `${this.run}.${this.nextNumber}`,
    };
  }

  /** How long ago the relay spoke last, or the server started when it has not spoken since. */
  silence({ id }: OfficialRelay): { readonly heard: boolean; readonly ms: number } {
    const heard = this.heard.get(id);
    return { heard: heard !== undefined, ms: this.now() - (heard?.at ?? this.startedAt) };
  }

  /** The players under the names their accounts have today, without those of no account the server knows, and
   *  none seen after `latest`. */
  private known({ revision, online, recent }: ToldPlayers, latest: number): ToldPlayers {
    const named = <Player extends OfficialPlayer | OfficialVisit>(player: Player): readonly Player[] => {
      if (player.account === undefined) return [player];
      const name = this.nameOf(player.account) ?? null;
      return name === null ? [] : [{ ...player, nick: name }];
    };
    return {
      revision,
      online: online.flatMap(named),
      recent: recent.flatMap(named).map((visit) => ({ ...visit, at: Math.min(visit.at, latest) })),
    };
  }

  /** The line under the name its account has today. */
  private today(line: OfficialChatLine): OfficialChatLine {
    const name = line.account === undefined ? undefined : this.nameOf(line.account);
    if (name === undefined) return line;
    const { id, text, at } = line;
    return name === null ? { id, from: null, text, at } : { ...line, from: name };
  }
}

/** One of each list in turn, so that no list is left out of what fits of them together. */
function inTurn<T>(lists: readonly (readonly T[])[]): readonly T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((list) => list.slice(i, i + 1))).flat();
}

/** The players under a revision that says what they are, whichever run of the server gives it. */
function revised(players: Omit<RemotePlayers, 'revision'>): RemotePlayers {
  return { revision: createHash('sha256').update(JSON.stringify(players)).digest('base64url'), ...players };
}
