import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  MAX_OFFICIAL_RECORDING_BYTES,
  MAX_OFFICIAL_REQUEST_BYTES,
  OFFICIAL_HEADERS,
  OFFICIAL_MATCH_KEPT_MS,
  OFFICIAL_PREFIX,
  OFFICIAL_ROUTES,
  type OfficialMatchResult,
  type OfficialMatchStart,
  type OfficialStakesAnswer,
  type OfficialSyncAnswer,
  type OfficialSyncRequest,
  parseMatchResult,
  parseMatchStart,
  parseStakesRequest,
  parseSyncRequest,
  RANKED_ID,
} from '@open-northland/net-protocol';
import { answerJson, InFlight, NO_CONTENT, OK, readCapped } from '../../http/answering.js';
import { AbortedError, BodyTooLargeError } from '../../http/body.js';
import { codeOf, errorMessage, type Log } from '../../log.js';
import { sha256Hex } from '../../sha256.js';
import type { Match } from '../matches.js';
import { leaderOf, type Notices } from '../notices/notices.js';
import type { Ranked } from '../ranked.js';
import {
  DamagedUploadError,
  DiskFullError,
  RecordingBusyError,
  type RecordingStore,
} from '../recordings/recording-store.js';
import type { RelayExchange } from './exchange.js';
import type { RelayGate, SignedCall } from './gate.js';
import type { LiveMatches } from './live-matches.js';
import { officialSettings } from './official-settings.js';
import { linkRefused, retryLater } from './refusals.js';
import type { OfficialRelay } from './relays.js';
import { resultAnswerOf, verdictOf } from './verdict.js';

const BUSY_SECONDS = 5;
const DISK_FULL_SECONDS = 600;
const MATCH_ID = `(${RANKED_ID})`;
const RECORDING_PATH = exactly(OFFICIAL_ROUTES.recording(MATCH_ID));

/** What an answer's body holds; undefined for an empty 204. */
type Answer = object | undefined;

interface LinkRoute {
  readonly method: 'POST' | 'PUT';
  readonly path: RegExp;
  readonly handle: (call: SignedCall, request: IncomingMessage, id: string) => Promise<Answer>;
}

export interface RelayLinkOptions {
  readonly ranked: Ranked;
  readonly gate: RelayGate;
  readonly exchange: RelayExchange;
  readonly live: LiveMatches;
  readonly recordings: RecordingStore;
  readonly notices: Notices | null;
  /** A match may have become one to run again: it went into review, or its recording came. */
  readonly reviewable: () => void;
  /** The raw public key that checks tickets, in base64url; null without accounts. */
  readonly ticketKey: string | null;
  readonly log: Log;
}

/**
 * The server's end of the official link: the relays tell what they play and hear what the others do. Every
 * call is signed, none knows a player's session, and each may come twice. `docs/NETWORK.md`, "The official
 * link", is the contract.
 */
export class RelayLink {
  private readonly inFlight = new InFlight();
  private readonly routes: readonly LinkRoute[];

  constructor(private readonly options: RelayLinkOptions) {
    const json =
      <Body>(
        parse: (raw: unknown) => Body,
        handle: (relay: OfficialRelay, body: Body, id: string) => Answer | Promise<Answer>,
      ) =>
      async (call: SignedCall, request: IncomingMessage, id: string): Promise<Answer> =>
        handle(call.relay, await this.readBody(call, request, parse), id);
    const route = (method: LinkRoute['method'], path: string, handle: LinkRoute['handle']): LinkRoute => ({
      method,
      path: exactly(path),
      handle,
    });
    this.routes = [
      route(
        'POST',
        OFFICIAL_ROUTES.sync,
        json(parseSyncRequest, (relay, body) => this.sync(relay, body)),
      ),
      route(
        'POST',
        OFFICIAL_ROUTES.stakes,
        json(parseStakesRequest, (_, { accounts }) => this.stakes(accounts)),
      ),
      route(
        'PUT',
        OFFICIAL_ROUTES.match(MATCH_ID),
        json(parseMatchStart, (relay, body, id) => this.start(relay, id, body)),
      ),
      { method: 'PUT', path: RECORDING_PATH, handle: (...sent) => this.recording(...sent) },
      route(
        'POST',
        OFFICIAL_ROUTES.result(MATCH_ID),
        json(parseMatchResult, (relay, body, id) => this.result(relay, id, body)),
      ),
    ];
  }

  owns(path: string): boolean {
    return path.startsWith(OFFICIAL_PREFIX);
  }

  /** Whether the request may take longer than any other: a recording on its way across the world. */
  takesLong(request: IncomingMessage): boolean {
    return request.method === 'PUT' && RECORDING_PATH.test(request.url ?? '');
  }

  async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    await this.inFlight.run(
      answerJson(request, response, {
        handle: async () => {
          const body = await this.dispatch(request);
          return { status: body === undefined ? NO_CONTENT : OK, body };
        },
        headers: () => ({ [OFFICIAL_HEADERS.time]: String(this.options.ranked.now()) }),
        failed: (error) => {
          this.options.log('relay call failed', { path: request.url, error: errorMessage(error) });
          return linkRefused('internal');
        },
      }),
    );
  }

  idle(): Promise<void> {
    return this.inFlight.idle();
  }

  private dispatch(request: IncomingMessage): Promise<Answer> {
    const call = this.options.gate.admit(request);
    // The signature covers the address as it was sent, so what follows the path is refused with it.
    const matching = this.routes.filter(({ path }) => path.test(request.url ?? ''));
    const route = matching.find(({ method }) => method === request.method);
    if (route === undefined) throw linkRefused(matching.length === 0 ? 'notFound' : 'methodNotAllowed');
    return route.handle(call, request, route.path.exec(request.url ?? '')?.[1] ?? '');
  }

  private async sync(
    relay: OfficialRelay,
    { rooms, players, playersHeard, chat, accounts, cursor, live }: OfficialSyncRequest,
  ): Promise<OfficialSyncAnswer> {
    const { ranked, exchange, notices, ticketKey } = this.options;
    exchange.take(relay, { rooms, players, chat });
    this.options.live.hear(relay.id, live);
    notices?.rooms(relay.id, rooms);
    const file = await ranked.settings.current();
    const season = ranked.seasons.current();
    return {
      settings: file === null || season === null ? null : officialSettings(file),
      season: season === null ? null : { id: season.id, name: season.name },
      ticketKey,
      ...exchange.lobbiesFor(relay, playersHeard),
      ...exchange.linesFor(relay, cursor),
      names: accounts.flatMap((account) => {
        const name = ranked.players.name(account);
        return name === undefined ? [] : [{ account, name }];
      }),
    };
  }

  private stakes(accounts: readonly string[]): OfficialStakesAnswer {
    const { players, seasons } = this.options.ranked;
    this.requireAccounts(accounts);
    const season = seasons.current();
    if (season === null) throw linkRefused('seasonMissing');
    const [a, b] = accounts;
    return {
      stakes: a === undefined || b === undefined ? null : players.stakes(a, b),
      standings: Object.fromEntries(accounts.map((account) => [account, players.shown(season.id, account)])),
    };
  }

  private start(
    relay: OfficialRelay,
    id: string,
    { map, speed, players, at, sentAt }: OfficialMatchStart,
  ): undefined {
    const { ranked, live, notices } = this.options;
    if (this.known(relay, id) !== null) return;
    if (sentAt - at > OFFICIAL_MATCH_KEPT_MS) throw linkRefused('matchTooOld');
    this.requireAccounts(players.map(({ account }) => account));
    const startedAt = ranked.matches.onOurClock({ at, sentAt });
    if (players.some(({ account }) => ranked.players.wasBarred(account, startedAt))) {
      throw linkRefused('playerBarred');
    }
    const match = ranked.matches.start({ id, relay: relay.id, map, speed, players }, { at, sentAt });
    if (match === null) throw linkRefused('seasonMissing');
    live.hear(relay.id, [id]);
    notices?.started(match);
  }

  private async recording(call: SignedCall, request: IncomingMessage, id: string): Promise<undefined> {
    const match = this.require(call.relay, id);
    if (match.recording !== null) return;
    if (Number(request.headers['content-length'] ?? 0) > MAX_OFFICIAL_RECORDING_BYTES) {
      throw linkRefused('bodyTooLarge');
    }
    try {
      await this.options.recordings.take(match, request, call.sha256);
    } catch (error) {
      if (error instanceof RecordingBusyError) throw retryLater('busy', BUSY_SECONDS);
      if (error instanceof DamagedUploadError) throw linkRefused('bodyDamaged');
      if (error instanceof BodyTooLargeError) throw linkRefused('bodyTooLarge');
      if (error instanceof DiskFullError) {
        this.options.log('no room for recordings', { match: id });
        throw retryLater('storageFull', DISK_FULL_SECONDS);
      }
      // The relay went away or fell silent, and there is nobody to answer.
      if (request.destroyed && !request.complete) throw new AbortedError(errorMessage(error));
      this.options.log('recording not stored', {
        match: id,
        code: codeOf(error),
        error: errorMessage(error),
      });
      throw linkRefused('internal');
    }
    this.options.reviewable();
    return undefined;
  }

  private result(
    relay: OfficialRelay,
    id: string,
    { outcome, endedAt, sentAt }: OfficialMatchResult,
  ): object {
    const { ranked, notices, log } = this.options;
    const before = this.require(relay, id);
    const { winner } = outcome;
    if (winner !== null && !before.players.some(({ account }) => account === winner)) {
      throw linkRefused('badRequest');
    }
    const leader = leaderOf(ranked, before.season);
    const match =
      ranked.matches.decide(id, verdictOf(outcome), 'relay', {
        endedAt: { at: endedAt, sentAt },
        tick: outcome.tick,
      }) ?? before;
    if (match.state !== before.state) {
      if (match.state === 'review') {
        log('match in review', { match: id, relay: relay.id, recorded: outcome.recorded });
      }
      // What there is of it would only make the end look wrong.
      if (!outcome.recorded) ranked.reruns.end(id, 'refused', 'its relay has no whole recording of it');
      notices?.ended(match, leader);
      if (match.state === 'review') this.options.reviewable();
    }
    return resultAnswerOf(match);
  }

  /** The match as it stands, null when nobody told of it; refuses another relay's. */
  private known({ id: relay }: OfficialRelay, id: string): Match | null {
    const match = this.options.ranked.matches.byId(id);
    if (match !== null && match.relay !== relay) throw linkRefused('matchTaken');
    return match;
  }

  private require(relay: OfficialRelay, id: string): Match {
    const match = this.known(relay, id);
    if (match === null) throw linkRefused('matchUnknown');
    return match;
  }

  private requireAccounts(accounts: readonly string[]): void {
    const { players } = this.options.ranked;
    if (accounts.some((account) => players.name(account) === undefined)) throw linkRefused('accountUnknown');
  }

  private async readBody<Body>(
    { relay, sha256 }: SignedCall,
    request: IncomingMessage,
    parse: (raw: unknown) => Body,
  ): Promise<Body> {
    const bytes = await readCapped(request, MAX_OFFICIAL_REQUEST_BYTES, () => linkRefused('bodyTooLarge'));
    if (sha256Hex(bytes) !== sha256) throw linkRefused('bodyDamaged');
    try {
      return parse(JSON.parse(bytes.toString('utf8')));
    } catch (error) {
      // A relay of another build, most likely: its operator finds the reason here.
      this.options.log('relay call refused', {
        relay: relay.id,
        path: request.url,
        reason: errorMessage(error),
      });
      throw linkRefused('badRequest');
    }
  }
}

function exactly(path: string): RegExp {
  return new RegExp(`^${path}$`);
}
