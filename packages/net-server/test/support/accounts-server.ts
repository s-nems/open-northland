import { createHash, createPublicKey, generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  type AccountStanding,
  type EntryTicket,
  OFFICIAL_CLOCK_TOLERANCE_MS,
  OFFICIAL_HEADERS,
  OFFICIAL_ROUTES,
  type OfficialRefusalCode,
  type OfficialStanding,
  type OfficialSyncAnswer,
  type OfficialTicket,
  officialSignedText,
  parseSyncRequest,
  type RankedTicket,
  TICKET_LIFETIME_MS,
  TICKET_VERSION,
  type TicketAccount,
} from '@open-northland/net-protocol';
import { RANKED_SETTINGS } from './official-host.js';

const LOOPBACK = '127.0.0.1';
const OK = 200;
const NO_CONTENT = 204;
const REFUSED = 400;
const JSON_TYPE = { 'content-type': 'application/json' };

export interface OfficialRequest {
  readonly method: string;
  readonly path: string;
  readonly body: Buffer;
}

/** A canned answer in place of the server's own; `hang` never answers. */
export type Canned =
  | { readonly status: number; readonly body: string; readonly headers?: Readonly<Record<string, string>> }
  | 'hang';

/**
 * An accounts server on a port of its own that checks each request as the real one does and otherwise
 * says what the test wants: no database, no rating.
 */
export class AccountsServer {
  /** The requests it took, in order; the syncs apart. */
  readonly requests: OfficialRequest[] = [];
  readonly syncs: ReturnType<typeof parseSyncRequest>[] = [];
  /** False for a server whose accounts are switched off. */
  accounts = true;
  /** What the next syncs answer beside the ticket key and the word on the relay's players. */
  sync: Omit<OfficialSyncAnswer, 'ticketKey' | 'playersHeard'> = {
    settings: { ...RANKED_SETTINGS },
    season: { id: 1, name: 'First' },
    unheard: [],
    rooms: [],
    players: null,
    chat: [],
    names: [],
    run: 'run-1',
    cursor: 'c0',
  };
  /** How every account stands. */
  standing: OfficialStanding = { rating: 1500, games: 0, won: 0, lost: 0 };
  /** The answer to a result. */
  result: unknown = { state: 'unrated', changes: [] };
  /** Answers instead of the server while it gives one. */
  canned: (request: OfficialRequest) => Canned | null = () => null;
  /** How far its clock is ahead. */
  aheadMs = 0;
  /** The relay's public key; null takes any relay. */
  relayKey: string | null = null;
  private readonly tickets = generateKeyPairSync('ed25519');
  private playersHeard: string | null = null;
  private server: Server | null = null;
  private port = 0;

  constructor(
    /** Unix epoch milliseconds. */
    private readonly wallClock: () => number = Date.now,
  ) {}

  get url(): string {
    return `http://${LOOPBACK}:${this.port}`;
  }

  /** Listen, on the same port as before when it was down. */
  async up(): Promise<this> {
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('error', () => undefined);
      request.on('end', () => {
        const answer = this.answer(request, Buffer.concat(chunks));
        if (answer === 'hang') return;
        const { status, body, headers } = answer;
        const stamp = { [OFFICIAL_HEADERS.time]: String(this.now()) };
        response.writeHead(status, { ...JSON_TYPE, ...stamp, ...headers }).end(body);
      });
    });
    this.server = server;
    await new Promise<void>((resolve) => server.listen(this.port, LOOPBACK, resolve));
    this.port = (server.address() as AddressInfo).port;
    return this;
  }

  async down(): Promise<void> {
    const { server } = this;
    this.server = null;
    if (server === null) return;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }

  /** A ticket for a ranked room, `change`d where a test wants another. */
  ticket(standing: AccountStanding, change: Partial<RankedTicket> = {}): string {
    return this.seal({ ...this.stamp(), for: 'ranked', ...standing, ...change });
  }

  /** A ticket for coming to the relay. */
  entryTicket({ account, name }: TicketAccount, change: Partial<EntryTicket> = {}): string {
    return this.seal({ ...this.stamp(), for: 'entry', account, name, ...change });
  }

  private stamp() {
    const exp = this.now() + TICKET_LIFETIME_MS;
    return { v: TICKET_VERSION, relay: 'eu', exp, nonce: randomUUID() } as const;
  }

  private seal(ticket: OfficialTicket): string {
    const payload = Buffer.from(JSON.stringify(ticket)).toString('base64url');
    const signature = sign(null, Buffer.from(payload), this.tickets.privateKey).toString('base64url');
    return `${payload}.${signature}`;
  }

  get ticketKey(): string {
    return this.tickets.publicKey.export({ format: 'jwk' }).x ?? '';
  }

  /** The paths it took, without the syncs. */
  get paths(): readonly string[] {
    return this.requests.map(({ path }) => path);
  }

  private now(): number {
    return this.wallClock() + this.aheadMs;
  }

  private answer(incoming: IncomingMessage, body: Buffer): Canned {
    const request = { method: incoming.method ?? '', path: incoming.url ?? '', body };
    const canned = this.canned(request);
    if (canned !== null) return canned;
    const refusal = this.refusalOf(incoming, request);
    if (refusal !== null) return { status: REFUSED, body: JSON.stringify({ error: refusal }) };
    if (request.path === OFFICIAL_ROUTES.sync) {
      const sync = parseSyncRequest(JSON.parse(body.toString()));
      this.syncs.push(sync);
      const ticketKey = this.accounts ? this.ticketKey : null;
      this.playersHeard = sync.players?.revision ?? this.playersHeard;
      return {
        status: OK,
        body: JSON.stringify({ ...this.sync, ticketKey, playersHeard: this.playersHeard }),
      };
    }
    this.requests.push(request);
    if (request.path === OFFICIAL_ROUTES.stakes) {
      const { accounts } = JSON.parse(body.toString()) as { accounts: string[] };
      const of = (value: unknown) => Object.fromEntries(accounts.map((account) => [account, value]));
      const stakes = accounts.length === 1 ? null : of({ win: 12, loss: 9 });
      return { status: OK, body: JSON.stringify({ stakes, standings: of(this.standing) }) };
    }
    if (request.method === 'PUT') return { status: NO_CONTENT, body: '' };
    return { status: OK, body: JSON.stringify(this.result) };
  }

  private refusalOf(
    { headers }: IncomingMessage,
    { method, path, body }: OfficialRequest,
  ): OfficialRefusalCode | null {
    const time = Number(headers[OFFICIAL_HEADERS.time]);
    if (Math.abs(time - this.now()) > OFFICIAL_CLOCK_TOLERANCE_MS) return 'clockOff';
    const sha256 = createHash('sha256').update(body).digest('hex');
    if (headers[OFFICIAL_HEADERS.sha256] !== sha256) return 'bodyDamaged';
    if (this.relayKey === null) return null;
    const relay = String(headers[OFFICIAL_HEADERS.relay]);
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: this.relayKey }, format: 'jwk' });
    const signature = Buffer.from(String(headers[OFFICIAL_HEADERS.signature]), 'base64url');
    const text = officialSignedText({ method, path, time, sha256, relay });
    return verify(null, Buffer.from(text), key, signature) ? null : 'relayRefused';
  }
}
