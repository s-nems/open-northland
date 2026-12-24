import { join } from 'node:path';
import type { Auth } from '../auth/auth.js';
import type { JsonRoute } from '../http/json-routes.js';
import type { OutgoingFetch } from '../http/outgoing.js';
import type { PublicRead, PublicStream } from '../http/public-reads.js';
import { errorMessage, type Log } from '../log.js';
import { RelayExchange } from './link/exchange.js';
import { RelayGate } from './link/gate.js';
import { LiveMatches } from './link/live-matches.js';
import { RelayLink } from './link/relay-link.js';
import type { OfficialRelay } from './link/relays.js';
import { leaderOf, Notices, type NoticesConfig } from './notices/notices.js';
import type { Ranked } from './ranked.js';
import { PublicReplays } from './recordings/public-replay.js';
import { RecordingStore } from './recordings/recording-store.js';
import { reportRoute } from './reports/route.js';
import { ticketRoute } from './tickets/route.js';
import { openTicketKey, TICKET_KEY_NAME } from './tickets/ticket-key.js';

/** How often the server looks for matches whose relay died and for a season that began. */
const SWEEP_MS = 30_000;
const MS_PER_SECOND = 1000;

/** What a deployment sets of ranked play. */
export interface RankedServiceConfig {
  /** The relays that may play ranked matches; none leaves the ladder and its reads. */
  readonly relays: readonly OfficialRelay[];
  /** Absolute path of the directory holding the recordings. */
  readonly recordingsDir: string;
  /** Past this many bytes the oldest recordings go; null keeps every one. */
  readonly maxRecordingsBytes: number | null;
  /** Null tells no chat. */
  readonly notices: NoticesConfig | null;
}

export interface RankedServiceOptions extends RankedServiceConfig {
  readonly ranked: Ranked;
  readonly auth: Pick<Auth, 'requireSession'>;
  /** Where the key of the tickets lives, beside the database. */
  readonly keyDir: string;
  readonly trustForwardedFor: boolean;
  readonly fetch: OutgoingFetch;
  readonly log: Log;
  /** A clock that never goes back, in milliseconds. */
  readonly steadyNow?: () => number;
}

/** Ranked play in the health report: numbers, and no player's. */
export interface RankedHealth {
  /** Each official relay and the seconds since it last spoke, null for not since the start. */
  readonly relays: readonly { readonly id: string; readonly silentSeconds: number | null }[];
  readonly running: number;
  /** Matches that wait for a re-run or the operator. */
  readonly review: number;
  readonly recordings: {
    readonly count: number;
    readonly bytes: number;
    /** The operator's limit, null without one. */
    readonly maxBytes: number | null;
    /** The disk has no room for more. */
    readonly full: boolean;
  };
}

/** The part of ranked play that only a running server needs: the relays' link, tickets, recordings, players'
 *  reports and notices, around the ledger the operator's commands share. */
export class RankedService {
  /** The routes that know who asks. */
  readonly routes: readonly JsonRoute[];
  /** Everything open to all, the ledger's reads included. */
  readonly reads: readonly (PublicRead | PublicStream)[];
  readonly link: RelayLink;
  readonly notices: Notices | null;
  private readonly recordings: RecordingStore;
  private readonly exchange: RelayExchange;
  private readonly live: LiveMatches;
  private timer: NodeJS.Timeout | null = null;
  private diskFull = false;

  constructor(private readonly options: RankedServiceOptions) {
    const { ranked, auth, relays, trustForwardedFor, fetch, log } = options;
    const steadyNow = options.steadyNow ?? (() => performance.now());
    const key = openTicketKey(join(options.keyDir, TICKET_KEY_NAME));
    this.recordings = new RecordingStore({
      dir: options.recordingsDir,
      maxBytes: options.maxRecordingsBytes,
      matches: ranked.matches,
      log,
    });
    this.exchange = new RelayExchange(relays, steadyNow);
    this.live = new LiveMatches(ranked.matches, steadyNow);
    this.notices =
      options.notices === null
        ? null
        : new Notices({ config: options.notices, ranked, fetch, steadyNow, log });
    this.link = new RelayLink({
      ranked,
      gate: new RelayGate({ relays, now: ranked.now, steadyNow, log }),
      exchange: this.exchange,
      live: this.live,
      recordings: this.recordings,
      notices: this.notices,
      ticketKey: key.publicKey,
      log,
    });
    const replays = new PublicReplays({
      matches: ranked.matches,
      recordings: this.recordings,
      trustForwardedFor,
      steadyNow,
      log,
    });
    this.reads = [...ranked.reads, replays.read];
    this.routes = [
      ticketRoute({ auth, ranked, relays, key, steadyNow }),
      reportRoute({ auth, ranked, steadyNow }),
    ];
  }

  /** Makes the recordings' directory and starts looking after what nobody asks for. */
  async start(): Promise<void> {
    await this.recordings.open();
    await this.sweep();
    this.timer = setInterval(() => {
      this.sweep().catch((error: unknown) => {
        this.options.log('ranked sweep failed', { error: errorMessage(error) });
      });
    }, SWEEP_MS);
    this.timer.unref();
  }

  /** Ends the matches of dead relays, tells of a new season and keeps the recordings within their limit. */
  async sweep(): Promise<void> {
    const { ranked, log } = this.options;
    for (const match of this.live.sweep()) {
      log('match given up', { match: match.id, relay: match.relay });
      this.notices?.ended(match, leaderOf(ranked, match.season));
    }
    this.notices?.seasons();
    await this.recordings.prune();
    this.diskFull = (await this.recordings.room()) === 0;
  }

  health(): RankedHealth {
    const { ranked, relays, maxRecordingsBytes: maxBytes } = this.options;
    return {
      relays: relays.map((relay) => {
        const silentMs = this.exchange.silenceMs(relay);
        return {
          id: relay.id,
          silentSeconds: silentMs === null ? null : Math.floor(silentMs / MS_PER_SECOND),
        };
      }),
      running: ranked.matches.count({ state: 'running' }),
      review: ranked.matches.count({ state: 'review' }),
      recordings: { ...ranked.matches.recordingTotals(), maxBytes, full: this.diskFull },
    };
  }

  async close(): Promise<void> {
    if (this.timer !== null) clearInterval(this.timer);
    await this.notices?.close();
  }
}
