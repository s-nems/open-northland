import { randomBytes } from 'node:crypto';
import {
  MAX_HALL_CHAT_LINES,
  MAX_REMOTE_ROOMS,
  type OfficialChatLine,
  type OfficialRoom,
  type OfficialSyncAnswer,
  type OfficialSyncRequest,
  type RemoteRoom,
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
  readonly rooms: readonly OfficialRoom[];
  readonly at: number;
}

interface KeptLine {
  /** Counts the lines as they came, which is not the order they were said in. */
  readonly number: number;
  readonly relay: string;
  readonly line: OfficialChatLine;
}

/**
 * What the official relays tell each other: their open ranked rooms and the lines said in their halls. It
 * is in memory only: every relay keeps the lines for itself and brings its own again after a restart of the
 * server.
 */
export class RelayExchange {
  private readonly heard = new Map<string, Heard>();
  /** By the time they were said. */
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
  take({ id }: OfficialRelay, { rooms, chat }: Pick<OfficialSyncRequest, 'rooms' | 'chat'>): void {
    const known = new Set(this.lines.filter(({ relay }) => relay === id).map(({ line }) => line.id));
    const added = chat
      .filter((line) => !known.has(line.id))
      .filter(() => this.limiter.take([{ budget: HALL_LINES, key: id }]) === null)
      .map((line): KeptLine => ({ number: this.nextNumber++, relay: id, line }));
    if (added.length > 0) {
      this.lines = [...this.lines, ...added]
        .sort((a, b) => a.line.at - b.line.at)
        .slice(-MAX_HALL_CHAT_LINES);
    }
    this.heard.set(id, { rooms, at: this.now() });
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
        .map(({ line, relay }) => ({ ...line, relay })),
      run: this.run,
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
