import { createHash } from 'node:crypto';
import {
  MAX_HALL_CHAT_LINES,
  MAX_SYNC_CHAT_LINES,
  OFFICIAL_ROUTES,
  type OfficialChatLine,
  type OfficialPlayers,
  type OfficialSettings,
  type OfficialSyncAnswer,
  type OfficialSyncRequest,
  parseSyncAnswer,
  type RoomSummary,
} from '@open-northland/net-protocol';
import type { HallBoard } from '../../relay/hall/board.js';
import type { Relay } from '../../relay/relay.js';
import { type RelayLog, wholeSeconds } from '../../relay/relay-log.js';
import type { OfficialApi } from './api-client.js';
import { RemoteLobbies } from './remote-lobby.js';

/** The pace while somebody looks at the hall, whom the other relays may have news for. */
export const SYNC_BUSY_MS = 1000;
export const SYNC_IDLE_MS = 15_000;
/** What happens here goes out no sooner than this after the last exchange. With the time an exchange takes, the
 *  server's allowance of calls lasts however much happens. */
export const SYNC_GAP_MS = 250;
/** How long the server may be silent before no new match starts: over one idle pace and one request that
 *  ran out of time, so a single hiccup closes nothing. */
export const UNREACHABLE_AFTER_MS = 45_000;

/** The reasons of one silence worth a log line each. */
const MAX_LOGGED_REASONS = 8;

/** What the sync does with the relay. */
export interface SyncedRelay extends Pick<Relay, 'learnNames' | 'rankedPointsMoved'> {
  readonly hall: Pick<HallBoard, 'occupied' | 'ownLobby' | 'showRemote' | 'hear' | 'ownLines' | 'accounts'>;
}

export interface SyncOptions {
  readonly api: Pick<OfficialApi, 'ask' | 'onOwnClock' | 'onServerClock'>;
  readonly relayId: string;
  readonly relay: () => SyncedRelay;
  /** The matches to name as going on. */
  readonly live: () => readonly string[];
  /** The key that checks tickets, with every answer; null while the server has no accounts. */
  readonly ticketKey: (key: string | null) => void;
  /** The server answers again after it had not. */
  readonly back: () => void;
  readonly log: RelayLog;
}

/**
 * The regular exchange with the accounts server: this relay's rooms, players and hall lines go out, the
 * settings of the day and what goes on on the other relays come in. It also is what tells whether the server
 * is there.
 */
export class Sync {
  /** Lines said here that no answered sync has brought to this run of the server, by their ids, the oldest
   *  first. */
  private readonly unsent = new Map<string, OfficialChatLine>();
  /** The run of the server that answered last. */
  private run: string | null = null;
  private cursor: string | null = null;
  private current: OfficialSettings | null = null;
  /** The season named last; null before the first. */
  private season: number | null = null;
  /** The settings as they came last, to tell a change. */
  private told = '';
  private busy = false;
  /** All on the monotonic clock. */
  private now = 0;
  /** When the last exchange was over; null before the first. */
  private exchangedAt: number | null = null;
  private answeredAt: number | null = null;
  private silentSince: number | null = null;
  /** Why the server was silent since then, each logged once. */
  private readonly reasons = new Set<string>();
  /** The rooms as the last answered sync told of them. */
  private roomsTold: string | null = null;
  /** The revision of the players here that the server said last it has. */
  private playersTold: string | null = null;
  /** When this run of the server was last asked for names. */
  private namesAskedAt: number | null = null;
  private readonly others: RemoteLobbies;

  constructor(private readonly options: SyncOptions) {
    this.others = new RemoteLobbies(options.relayId, (time) => options.api.onOwnClock(time));
  }

  /** The settings of the day; the same object until something in them changes. */
  get settings(): OfficialSettings | null {
    return this.current;
  }

  get reachable(): boolean {
    return this.answeredAt !== null && this.now - this.answeredAt < UNREACHABLE_AFTER_MS;
  }

  /** A line was said in the hall here, or is known to be an account's by now. What the server missed for long
   *  is no news any more. */
  said(line: OfficialChatLine): void {
    this.unsent.set(line.id, line);
    const [oldest] = this.unsent.keys();
    if (oldest !== undefined && this.unsent.size > MAX_HALL_CHAT_LINES) this.unsent.delete(oldest);
  }

  poll(now: number): void {
    const reached = this.reachable;
    this.now = now;
    if (reached && !this.reachable) {
      this.options.log('ranked games closed', { reason: 'the accounts server does not answer' });
      this.options.relay().hall.showRemote(this.others.forget());
    }
    if (this.busy || !this.due()) return;
    this.busy = true;
    this.exchange()
      .catch((err: unknown) => this.failed(String(err)))
      .finally(() => {
        this.busy = false;
        this.exchangedAt = this.now;
      });
  }

  private async exchange(): Promise<void> {
    const { api, relay, live } = this.options;
    // Lines travel on the server's clock: the relays' own need not agree, and a hall is read by time.
    const told = [...this.unsent.values()].slice(0, MAX_SYNC_CHAT_LINES);
    const chat = told.map((line) => ({ ...line, at: api.onServerClock(line.at) }));
    const { rooms, players } = relay().hall.ownLobby();
    const revision = revisionOf(players);
    const asksNames = this.namesAskedAt === null || this.now - this.namesAskedAt >= SYNC_IDLE_MS;
    const askedAt = this.now;
    const request: OfficialSyncRequest = {
      rooms,
      players: revision === this.playersTold ? null : { revision, ...this.onServerClock(players) },
      playersHeard: this.others.playersHeard,
      chat,
      accounts: asksNames ? relay().hall.accounts() : [],
      cursor: this.cursor,
      live: live(),
    };
    const answer = await api.ask('POST', OFFICIAL_ROUTES.sync, request, parseSyncAnswer);
    if (!answer.ok) {
      this.failed(answer.reason);
      return;
    }
    const isNewRun = answer.body.run !== this.run;
    this.roomsTold = listing(rooms);
    this.playersTold = answer.body.playersHeard;
    if (asksNames) this.namesAskedAt = askedAt;
    else if (isNewRun) this.namesAskedAt = null;
    this.sent(told, answer.body.run);
    this.take(answer.body);
    // Last: a fault in the relay's part of it counts as no answer, so it is logged once and closes the games.
    this.answered();
  }

  private onServerClock({ online, recent }: OfficialPlayers): OfficialPlayers {
    const { api } = this.options;
    return { online, recent: recent.map((visit) => ({ ...visit, at: api.onServerClock(visit.at) })) };
  }

  private take(answer: OfficialSyncAnswer): void {
    const { settings, season, ticketKey, chat, names, cursor } = answer;
    const { api, relay, relayId } = this.options;
    this.options.ticketKey(ticketKey);
    this.cursor = cursor;
    this.follow(season === null ? null : settings);
    if (season !== null && season.id !== this.season) {
      this.season = season.id;
      relay().rankedPointsMoved();
    }
    relay().hall.showRemote(this.others.take(answer, this.now));
    relay().learnNames(names);
    relay().hall.hear(
      chat.filter((line) => line.relay !== relayId).map((line) => ({ ...line, at: api.onOwnClock(line.at) })),
    );
  }

  private follow(settings: OfficialSettings | null): void {
    const told = JSON.stringify(settings);
    if (told === this.told) return;
    this.told = told;
    // The room compares the closing time with the relay's clock.
    const closesAt = settings?.closesAt == null ? null : this.options.api.onOwnClock(settings.closesAt);
    this.current = settings === null ? null : { ...settings, closesAt };
    this.options.log('ranked settings', {
      accepting: settings?.accepting ?? false,
      maps: settings?.pool.length ?? 0,
    });
  }

  /** The server has these lines, but not what became of them since. A new run of it has no others, so it gets
   *  again what the hall kept. */
  private sent(lines: readonly OfficialChatLine[], run: string): void {
    for (const line of lines) if (this.unsent.get(line.id) === line) this.unsent.delete(line.id);
    if (run === this.run) return;
    this.run = run;
    const has = new Set(lines.map(({ id }) => id));
    for (const line of this.options.relay().hall.ownLines()) if (!has.has(line.id)) this.said(line);
  }

  private answered(): void {
    const { silentSince, answeredAt } = this;
    this.answeredAt = this.now;
    this.silentSince = null;
    this.reasons.clear();
    if (silentSince === null && answeredAt !== null) return;
    this.options.log('accounts server reached', {
      ...(silentSince === null ? {} : { silentSeconds: wholeSeconds(this.now - silentSince) }),
    });
    this.options.back();
  }

  private failed(reason: string): void {
    this.silentSince ??= this.now;
    if (this.reasons.has(reason) || this.reasons.size >= MAX_LOGGED_REASONS) return;
    this.reasons.add(reason);
    this.options.log('accounts server silent', { reason });
  }

  private due(): boolean {
    if (this.exchangedAt === null) return true;
    const since = this.now - this.exchangedAt;
    if (since >= SYNC_IDLE_MS) return true;
    if (since >= SYNC_BUSY_MS) return this.pressing;
    // What happens here is no reason to hurry a server that does not answer.
    return since >= SYNC_GAP_MS && this.silentSince === null && this.hasNews;
  }

  /** Somebody looks at the hall, there is news, or the server has just fallen silent. */
  private get pressing(): boolean {
    const { now, silentSince } = this;
    if (silentSince !== null && now - silentSince < UNREACHABLE_AFTER_MS) return true;
    return this.options.relay().hall.occupied || this.hasNews;
  }

  /** Something happened here that the other relays do not know of. */
  private get hasNews(): boolean {
    if (this.unsent.size > 0) return true;
    const { rooms, players } = this.options.relay().hall.ownLobby();
    return this.roomsTold !== listing(rooms) || this.playersTold !== revisionOf(players);
  }
}

/** Says what the players are, by this relay's own clock: the correction of it moves a little with every answer. */
function revisionOf(players: OfficialPlayers): string {
  return createHash('sha256').update(JSON.stringify(players)).digest('base64url');
}

/** The rooms but for their running clocks. */
function listing(rooms: readonly RoomSummary[]): string {
  return JSON.stringify(rooms.map((room) => ({ ...room, playedMs: room.playedMs !== null })));
}
