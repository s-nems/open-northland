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
import { QuietWork } from './quiet-work.js';
import type { Ranked } from './ranked.js';
import { rankedReads } from './reads.js';
import { ForgottenNames } from './recordings/forgotten-names.js';
import { PublicReplays } from './recordings/public-replay.js';
import { RecordingStore } from './recordings/recording-store.js';
import { reportRoute } from './reports/route.js';
import { Reruns } from './rerun/reruns.js';
import { type RerunLimits, RerunProcess, type RerunRunner } from './rerun/runner.js';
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
  /** Null runs no match again, so every one in review waits for the operator. */
  readonly reruns: RerunsConfig | null;
}

export interface RerunsConfig extends RerunLimits {
  /** The game's web host, without a trailing slash, for the content the matches were played on. */
  readonly contentUrl: string;
  /** Absolute path of the directory that keeps the content read from it. */
  readonly cacheDir: string;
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
  /** Absolute path of the program that runs a match again; null for a server built without it. */
  readonly rerunProgram: string | null;
  /** In place of a process of its own. */
  readonly rerunner?: RerunRunner;
}

/** Ranked play in the health report: numbers, and no player's. */
export interface RankedHealth {
  /** Each official relay and the seconds since it last spoke, null for not since the start. */
  readonly relays: readonly { readonly id: string; readonly silentSeconds: number | null }[];
  readonly running: number;
  /** Matches that wait for a re-run or the operator. */
  readonly review: number;
  /** Those of them that only the operator will decide. */
  readonly forOperator: number;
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
  private readonly reruns: Reruns | null;
  readonly quiet: QuietWork;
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
    this.exchange = new RelayExchange(relays, steadyNow, (account) => ranked.players.name(account));
    this.live = new LiveMatches(ranked.matches, steadyNow);
    this.notices =
      options.notices === null
        ? null
        : new Notices({ config: options.notices, ranked, fetch, steadyNow, log });
    this.reruns = this.openReruns();
    this.quiet = new QuietWork(
      [
        // First, so that no backlog of checks keeps a name past its time.
        new ForgottenNames({ ranked, recordings: this.recordings, log }),
        ...(this.reruns === null ? [] : [this.reruns]),
      ],
      ranked.now,
      log,
    );
    this.link = new RelayLink({
      ranked,
      gate: new RelayGate({ relays, now: ranked.now, steadyNow, log }),
      exchange: this.exchange,
      live: this.live,
      recordings: this.recordings,
      notices: this.notices,
      reviewable: () => this.quiet.look(),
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
    this.reads = [...rankedReads(ranked, relays), replays.read];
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

  /** Ends the matches of dead relays, tells of a new season, keeps the recordings within their limit and
   *  looks for work that can wait, what an operator asked for included. */
  async sweep(): Promise<void> {
    const { ranked, log } = this.options;
    for (const match of this.live.sweep()) {
      log('match given up', { match: match.id, relay: match.relay });
      this.notices?.ended(match, leaderOf(ranked, match.season));
    }
    // Taken without a chat to tell as well: one set up later must not hear of a season long under way.
    const begun = ranked.seasons.takeBegun();
    if (begun !== null) this.notices?.seasonBegan(begun.season, begun.before);
    await this.recordings.prune();
    this.diskFull = (await this.recordings.room()) === 0;
    this.quiet.look();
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
      forOperator:
        this.reruns === null ? ranked.matches.count({ state: 'review' }) : ranked.reruns.leftToOperator(),
      recordings: { ...ranked.matches.recordingTotals(), maxBytes, full: this.diskFull },
    };
  }

  async close(): Promise<void> {
    if (this.timer !== null) clearInterval(this.timer);
    this.reruns?.stop();
    await this.quiet.close();
    await this.notices?.close();
  }

  private openReruns(): Reruns | null {
    const { ranked, reruns: config, rerunProgram, rerunner, log } = this.options;
    if (config === null) return null;
    const runner = rerunner ?? (rerunProgram === null ? null : new RerunProcess(rerunProgram, config));
    if (runner === null) {
      log('match re-runs off', { reason: 'this server was built without the program that runs them' });
      return null;
    }
    const { contentUrl, cacheDir } = config;
    const { recordings, notices } = this;
    return new Reruns({ ranked, recordings, runner, contentUrl, cacheDir, notices, log });
  }
}
