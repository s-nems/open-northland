import { randomBytes } from 'node:crypto';
import {
  type HallChatLine,
  MAX_HALL_CHAT_LINES,
  MAX_REMOTE_ROOMS,
  type OfficialRoom,
  type OfficialSyncRequest,
  type RemoteChatLine,
  type RemoteRoom,
} from '@open-northland/net-protocol';
import { type Budget, RateLimiter } from '../../http/rate-limiter.js';
import type { OfficialRelay } from './relays.js';

/** A quiet relay speaks every 15 seconds, so three missed ones mean it is away. */
export const RELAY_AWAY_MS = 45_000;
/** What one relay may add to everybody's hall; a hall's own allowances keep an honest one far below. */
const HALL_LINES: Budget = { name: 'hall', amount: 120, windowMs: 60_000 };
const RUN_ID_BYTES = 6;

/** What a relay said last. */
interface Heard {
  readonly boot: string;
  /** The number of the next line of its hall it has not brought yet. */
  readonly nextLine: number;
  readonly rooms: readonly OfficialRoom[];
  readonly at: number;
}

interface KeptLine {
  readonly number: number;
  readonly relay: string;
  readonly line: HallChatLine;
}

/**
 * What the official relays tell each other: their open ranked rooms and the lines said in their halls. It
 * is in memory only, so a restart of the server forgets the lines, which every relay keeps for itself.
 */
export class RelayExchange {
  private readonly heard = new Map<string, Heard>();
  private lines: readonly KeptLine[] = [];
  private nextNumber = 0;
  /** Tells the cursors of this run from another's, whose line numbers mean nothing here. */
  private readonly run = randomBytes(RUN_ID_BYTES).toString('hex');
  private readonly limiter: RateLimiter;

  constructor(
    private readonly relays: readonly OfficialRelay[],
    /** A clock that never goes back, in milliseconds. */
    private readonly now: () => number,
  ) {
    this.limiter = new RateLimiter(now);
  }

  /** Takes in a relay's sync, again without effect. */
  take(
    { id }: OfficialRelay,
    { boot, rooms, chat, seq }: Pick<OfficialSyncRequest, 'boot' | 'rooms' | 'chat' | 'seq'>,
  ): void {
    const before = this.heard.get(id);
    const nextLine = before?.boot === boot ? before.nextLine : seq;
    const added = chat
      .slice(Math.max(0, nextLine - seq))
      .filter(() => this.limiter.take([{ budget: HALL_LINES, key: id }]) === null)
      .map((line): KeptLine => ({ number: this.nextNumber++, relay: id, line }));
    this.lines = [...this.lines, ...added].slice(-MAX_HALL_CHAT_LINES);
    this.heard.set(id, { boot, rooms, nextLine: Math.max(nextLine, seq + chat.length), at: this.now() });
  }

  /** The rooms of every other relay that still speaks. */
  roomsFor({ id }: OfficialRelay): RemoteRoom[] {
    return this.relays
      .filter((other) => other.id !== id && !this.isAway(other))
      .flatMap(({ id: relay, url }) =>
        (this.heard.get(relay)?.rooms ?? []).map((room) => ({ relay, url, room })),
      )
      .slice(0, MAX_REMOTE_ROOMS);
  }

  /** The other relays' lines after `cursor`, all that are kept for one of another run. */
  linesFor(
    { id }: OfficialRelay,
    cursor: string | null,
  ): { readonly chat: readonly RemoteChatLine[]; readonly cursor: string } {
    const [run, number] = (cursor ?? '').split('.');
    const from = run === this.run && /^\d+$/.test(number ?? '') ? Number(number) : 0;
    return {
      chat: this.lines
        .filter((kept) => kept.number >= from && kept.relay !== id)
        .map(({ line, relay }) => ({ ...line, relay })),
      cursor: `${this.run}.${this.nextNumber}`,
    };
  }

  isAway({ id }: OfficialRelay): boolean {
    const heard = this.heard.get(id);
    return heard === undefined || this.now() - heard.at > RELAY_AWAY_MS;
  }

  /** How long ago the relay spoke last; null when it has not since the server started. */
  silenceMs({ id }: OfficialRelay): number | null {
    const heard = this.heard.get(id);
    return heard === undefined ? null : this.now() - heard.at;
  }
}
