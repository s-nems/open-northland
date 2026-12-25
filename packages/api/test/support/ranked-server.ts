import { createHash, generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  OFFICIAL_HEADERS,
  OFFICIAL_RECORDING_TYPE,
  OFFICIAL_ROUTES,
  type OfficialMatchResult,
  type OfficialMatchStart,
  type OfficialOutcome,
  type OfficialSyncRequest,
  officialSignedText,
  type RecordedSession,
  type RecordingStart,
  RecordingWriter,
} from '@open-northland/net-protocol';
import { AUTH_PREFIX, Auth } from '../../src/auth/auth.js';
import { JsonRoutes } from '../../src/http/json-routes.js';
import type { OutgoingFetch } from '../../src/http/outgoing.js';
import { PublicReads } from '../../src/http/public-reads.js';
import type { NoticesConfig } from '../../src/ranked/notices/notices.js';
import { RANKED_PREFIX, RANKED_READS } from '../../src/ranked/ranked.js';
import type { RerunRunner } from '../../src/ranked/rerun/runner.js';
import { RankedService } from '../../src/ranked/service.js';
import { startApiServer } from '../../src/server.js';
import { DataStore } from '../../src/store.js';
import { GAME } from './auth-fixture.js';
import { type RankedWorld, rankedWorld } from './ranked-fixture.js';

/** One answer of the link. */
export interface LinkAnswer {
  readonly status: number;
  readonly body: unknown;
  readonly time: number;
}

/** What a test changes of a request that is right otherwise. */
export interface Tampering {
  readonly relay?: string;
  readonly time?: number;
  readonly key?: KeyObject;
  /** Sent in place of the bytes signed for. */
  readonly bytes?: Buffer;
  /** Asked in place of the path signed for. */
  readonly path?: string;
}

/** A relay as the operator runs one: it signs what it sends. */
export class FakeRelay {
  private readonly keys = generateKeyPairSync('ed25519');

  constructor(
    readonly id: 'eu' | 'na',
    private readonly address: () => string,
    private readonly now: () => number,
  ) {}

  get publicKey(): string {
    return this.keys.publicKey.export({ format: 'jwk' }).x ?? '';
  }

  /** The headers that say who sends `bytes`. */
  signed(method: string, path: string, bytes: Buffer, tampering: Tampering = {}): Record<string, string> {
    const { relay = this.id, time = this.now(), key = this.keys.privateKey } = tampering;
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const text = officialSignedText({ method, path, time, sha256, relay });
    return {
      [OFFICIAL_HEADERS.relay]: relay,
      [OFFICIAL_HEADERS.time]: String(time),
      [OFFICIAL_HEADERS.sha256]: sha256,
      [OFFICIAL_HEADERS.signature]: sign(null, Buffer.from(text), key).toString('base64url'),
    };
  }

  async send(
    method: string,
    path: string,
    bytes: Buffer,
    type: string,
    tampering: Tampering = {},
  ): Promise<LinkAnswer> {
    const response = await fetch(`${this.address()}${tampering.path ?? path}`, {
      method,
      headers: { 'content-type': type, ...this.signed(method, path, bytes, tampering) },
      body: new Uint8Array(tampering.bytes ?? bytes),
    });
    const answer = await response.text();
    return {
      status: response.status,
      body: answer === '' ? null : JSON.parse(answer),
      time: Number(response.headers.get(OFFICIAL_HEADERS.time)),
    };
  }

  json(method: string, path: string, body: unknown, tampering?: Tampering): Promise<LinkAnswer> {
    return this.send(method, path, Buffer.from(JSON.stringify(body)), 'application/json', tampering);
  }

  sync(body: Partial<OfficialSyncRequest> = {}): Promise<LinkAnswer> {
    const full: OfficialSyncRequest = {
      rooms: [],
      players: { revision: 'nobody', online: [], recent: [] },
      playersHeard: null,
      chat: [],
      accounts: [],
      cursor: null,
      live: [],
      ...body,
    };
    return this.json('POST', OFFICIAL_ROUTES.sync, full);
  }

  start(
    id: string,
    first: string,
    second: string,
    more: Partial<OfficialMatchStart> = {},
  ): Promise<LinkAnswer> {
    const now = this.now();
    const start: OfficialMatchStart = {
      map: 'bogata_kotlina',
      speed: 2,
      players: [
        { account: first, seat: 0, nation: 1 },
        { account: second, seat: 1, nation: 2 },
      ],
      at: now,
      sentAt: now,
      ...more,
    };
    return this.json('PUT', OFFICIAL_ROUTES.match(id), start);
  }

  result(
    id: string,
    outcome: Partial<OfficialOutcome>,
    more: Partial<OfficialMatchResult> = {},
  ): Promise<LinkAnswer> {
    const now = this.now();
    const result: OfficialMatchResult = {
      outcome: { ...WON, ...outcome },
      endedAt: now,
      sentAt: now,
      ...more,
    };
    return this.json('POST', OFFICIAL_ROUTES.result(id), result);
  }

  recording(id: string, bytes: Buffer, tampering?: Tampering): Promise<LinkAnswer> {
    return this.send('PUT', OFFICIAL_ROUTES.recording(id), bytes, OFFICIAL_RECORDING_TYPE, tampering);
  }
}

const WON: OfficialOutcome = {
  winner: null,
  reason: 'map',
  tick: 9000,
  hash: '0123abcd',
  review: false,
  recorded: true,
};

/** An API server with ranked play on a temporary directory, and two relays it knows. */
export interface RankedServer extends RankedWorld {
  readonly url: string;
  readonly port: number;
  readonly dir: string;
  readonly service: RankedService;
  readonly eu: FakeRelay;
  readonly na: FakeRelay;
  readonly logged: { readonly event: string; readonly fields?: Record<string, unknown> | undefined }[];
  /** Moves every clock on. */
  pass(ms: number): void;
  /** Signs an account in and returns its token. */
  signIn(account: string): string;
  /** A call of the game's own page, as `token` when given. */
  call(method: string, path: string, body?: unknown, token?: string): Promise<Response>;
  close(): Promise<void>;
}

export interface RankedServerOptions {
  readonly notices?: NoticesConfig;
  readonly fetch?: OutgoingFetch;
  readonly maxRecordingsBytes?: number;
  readonly requestTimeoutMs?: number;
  /** False for a server whose accounts are switched off. */
  readonly accounts?: boolean;
  /** Runs matches again; without it none is. */
  readonly rerunner?: RerunRunner;
  /** A world whose database a server had before, so the test closes it. */
  readonly world?: RankedWorld;
  /** The port of a server that this one takes the place of. */
  readonly port?: number;
  /** The public keys of real relays that come in place of the fake ones. */
  readonly relayKeys?: { readonly eu: string; readonly na: string };
}

export async function startRankedServer(options: RankedServerOptions = {}): Promise<RankedServer> {
  const dir = await mkdtemp(join(tmpdir(), 'on-api-ranked-'));
  const world = options.world ?? rankedWorld();
  let steady = 0;
  let url = '';
  const logged: { event: string; fields?: Record<string, unknown> | undefined }[] = [];
  const log = (event: string, fields?: Record<string, unknown>): void => {
    logged.push({ event, fields });
  };
  const relayOf = (id: 'eu' | 'na') =>
    new FakeRelay(
      id,
      () => url,
      () => world.now,
    );
  const [eu, na] = [relayOf('eu'), relayOf('na')];
  const steadyNow = () => steady;
  const auth = new Auth({
    database: world.database,
    enabled: options.accounts ?? true,
    cookieDomain: null,
    trustForwardedFor: true,
    now: () => world.now,
    steadyNow,
  });
  const service = new RankedService({
    ranked: world.ranked,
    auth,
    keyDir: dir,
    relays: [eu, na].map(({ id, publicKey }) => ({
      id,
      region: id,
      url: `wss://${id}.example`,
      publicKey: options.relayKeys?.[id] ?? publicKey,
    })),
    recordingsDir: join(dir, 'recordings'),
    maxRecordingsBytes: options.maxRecordingsBytes ?? null,
    notices: options.notices ?? null,
    reruns:
      options.rerunner === undefined
        ? null
        : { contentUrl: 'https://game.example', cacheDir: join(dir, 'content'), memoryMb: 1, timeoutMs: 1 },
    rerunProgram: null,
    ...(options.rerunner === undefined ? {} : { rerunner: options.rerunner }),
    fetch: options.fetch ?? fetch,
    steadyNow,
    log,
  });
  await service.start();
  const server = await startApiServer({
    port: options.port ?? 0,
    host: '127.0.0.1',
    store: new DataStore('unused'),
    routes: new JsonRoutes({
      prefixes: [AUTH_PREFIX],
      routes: [...auth.routes, ...service.routes],
      origins: [GAME],
      trustForwardedFor: true,
      steadyNow,
      log,
    }),
    reads: new PublicReads({
      prefix: RANKED_PREFIX,
      reads: service.reads,
      maxAgeSeconds: 10,
      budget: RANKED_READS,
      trustForwardedFor: true,
      steadyNow,
    }),
    ranked: service,
    ...(options.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: options.requestTimeoutMs }),
    log,
  });
  url = `http://127.0.0.1:${server.port}`;
  return Object.assign(world, {
    url,
    port: server.port,
    dir,
    service,
    eu,
    na,
    logged,
    pass: (ms: number) => {
      world.now += ms;
      steady += ms;
    },
    signIn: (account: string) => auth.sessions.start(account, 'token'),
    call: (method: string, path: string, body?: unknown, token?: string) =>
      fetch(`${url}${path}`, {
        method,
        headers: {
          origin: GAME,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    close: async () => {
      await server.close();
      await service.close();
      if (options.world === undefined) world.database.close();
      await rm(dir, { recursive: true, force: true });
    },
  });
}

export type RecordingPlayer = RecordingStart['players'][number];

/** A relay's recording of a match, written by the relay's own writer. */
export function recordingOf(
  match: string,
  players: readonly RecordingPlayer[],
  play: (writer: RecordingWriter) => void,
): string {
  let text = '';
  const digest = '0'.repeat(64);
  const writer = new RecordingWriter(
    (line) => {
      text += line;
    },
    {
      match,
      startedAt: 1000,
      session: { seed: 7 } as unknown as RecordedSession,
      players,
      identity: { client: 'build', version: '1.0.0', content: digest, map: digest },
    },
  );
  play(writer);
  return text;
}

export const gzipped = (text: string): Buffer => gzipSync(Buffer.from(text));
