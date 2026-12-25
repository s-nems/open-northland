import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  MAX_OFFICIAL_RECORDING_BYTES,
  MAX_OFFICIAL_REQUEST_BYTES,
  OFFICIAL_HEADERS,
  OFFICIAL_MATCH_KEPT_MS,
  OFFICIAL_PREFIX,
  type OfficialStakesAnswer,
  type OfficialSyncAnswer,
  parseMatchResult,
  parseMatchStart,
  parseStakesRequest,
  parseSyncRequest,
} from '@open-northland/net-protocol';
import { AbortedError, BodyTooLargeError, linger, readLimited } from '../../http/body.js';
import { RefusedError } from '../../http/refusal.js';
import { codeOf, errorMessage, type Log } from '../../log.js';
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

const OK = 200;
const NO_CONTENT = 204;
const BUSY_SECONDS = 5;
const DISK_FULL_SECONDS = 600;
/** The path part of a match's id, as `parseRankedId` allows one. */
const MATCH_ID = '([A-Za-z0-9_-]{1,64})';
const RECORDING_PATH = pathOf(`matches/${MATCH_ID}/recording`);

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
  private readonly running = new Set<Promise<void>>();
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
      path: pathOf(path),
      handle,
    });
    this.routes = [
      route(
        'POST',
        'sync',
        json(parseSyncRequest, (relay, body) => this.sync(relay, body)),
      ),
      route(
        'POST',
        'stakes',
        json(parseStakesRequest, (_, { accounts }) => this.stakes(accounts)),
      ),
      route(
        'PUT',
        `matches/${MATCH_ID}`,
        json(parseMatchStart, (relay, body, id) => this.start(relay, id, body)),
      ),
      { method: 'PUT', path: RECORDING_PATH, handle: (...sent) => this.recording(...sent) },
      route(
        'POST',
        `matches/${MATCH_ID}/result`,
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
    const serving = this.answer(request, response);
    this.running.add(serving);
    try {
      await serving;
    } finally {
      this.running.delete(serving);
    }
  }

  /** Waits until the calls in progress have their answers. */
  async idle(): Promise<void> {
    await Promise.allSettled(this.running);
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const body = await this.dispatch(request);
      await this.write(request, response, body === undefined ? NO_CONTENT : OK, body);
    } catch (error) {
      if (error instanceof AbortedError) {
        response.destroy();
        return;
      }
      const known = error instanceof RefusedError;
      if (!known) {
        this.options.log('relay call failed', { path: request.url, error: errorMessage(error) });
      }
      const { status, body, headers } = known ? error : linkRefused('internal');
      await this.write(request, response, status, body, headers);
    }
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
    { rooms, players, playersHeard, chat, accounts, cursor, live }: ReturnType<typeof parseSyncRequest>,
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
    { map, speed, players, at, sentAt }: ReturnType<typeof parseMatchStart>,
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
    { outcome, endedAt, sentAt }: ReturnType<typeof parseMatchResult>,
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
    if (Number(request.headers['content-length'] ?? 0) > MAX_OFFICIAL_REQUEST_BYTES) {
      throw linkRefused('bodyTooLarge');
    }
    let bytes: Buffer;
    try {
      bytes = await readLimited(request, MAX_OFFICIAL_REQUEST_BYTES);
    } catch (error) {
      throw error instanceof BodyTooLargeError ? linkRefused('bodyTooLarge') : error;
    }
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw linkRefused('bodyDamaged');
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

  private async write(
    request: IncomingMessage,
    response: ServerResponse,
    status: number,
    body: Answer,
    headers: RefusedError['headers'] = {},
  ): Promise<void> {
    if (response.destroyed) return;
    const bytes = body === undefined ? null : Buffer.from(JSON.stringify(body));
    response.writeHead(status, {
      'cache-control': 'no-store',
      [OFFICIAL_HEADERS.time]: String(this.options.ranked.now()),
      ...(bytes === null
        ? {}
        : { 'content-type': 'application/json; charset=utf-8', 'content-length': bytes.length }),
      ...headers,
    });
    const left = new Promise<void>((resolve) => {
      response.once('finish', resolve).once('close', resolve);
    });
    if (bytes === null) response.end();
    else response.end(bytes);
    linger(request);
    await left;
  }
}

function pathOf(route: string): RegExp {
  return new RegExp(`^${OFFICIAL_PREFIX}${route}$`);
}
