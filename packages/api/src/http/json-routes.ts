import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { errorMessage, type Log } from '../log.js';
import { AbortedError, BodyTooLargeError, linger, readLimited } from './body.js';
import { clientAddress } from './client-address.js';
import { ClientLimits } from './client-limits.js';
import { AllowedOrigins } from './origins.js';
import type { Budget } from './rate-limiter.js';
import { RefusedError, refused } from './refusal.js';
import { pathOf } from './response.js';

const JSON_TYPE = 'application/json';
const KIB = 1024;
/** Enough for any form a person fills in. */
const MAX_BODY_BYTES = 16 * KIB;
const PREFLIGHT_MAX_AGE_SECONDS = 86_400;
/** Everything one client writes, counted before its body is read. */
const WRITES: Budget = { name: 'writes', amount: 600, windowMs: 10 * 60_000 };
export const OK = 200;
export const NO_CONTENT = 204;

export interface JsonRequest<Body> {
  readonly request: IncomingMessage;
  /** What the groups of the route's path matched. */
  readonly params: readonly string[];
  readonly body: Body;
  /** The client's address, for rate limits only: never stored or logged. */
  readonly address: string;
}

export interface JsonAnswer {
  readonly status: number;
  /** Sent as JSON; left out for an empty answer. */
  readonly body?: unknown;
  /** Sent in place of JSON, for an address the browser itself opens. */
  readonly html?: string;
  readonly headers?: OutgoingHttpHeaders;
}

/** A schema of `packages/data`, as far as a route uses it. */
interface BodySchema<Body> {
  safeParse(raw: unknown): { readonly success: true; readonly data: Body } | { readonly success: false };
}

type Method = 'GET' | 'POST' | 'DELETE';
type Handler<Body> = (request: JsonRequest<Body>) => JsonAnswer | Promise<JsonAnswer>;

export interface JsonRoute {
  readonly method: Method;
  readonly path: RegExp;
  /** Whether the body is read as JSON; `handle` then checks it. */
  readonly takesBody: boolean;
  /** What one client may call this route, for one called by the clock; otherwise it counts as a write. */
  readonly budget?: Budget;
  readonly handle: (request: JsonRequest<unknown>) => JsonAnswer | Promise<JsonAnswer>;
}

/** A route without a body; whatever a client sends as one is dropped unread. */
export function plainRoute(method: Method, path: RegExp, handle: Handler<undefined>): JsonRoute {
  return {
    method,
    path,
    takesBody: false,
    handle: (request) => handle({ ...request, body: undefined }),
  };
}

/** A route whose body must be JSON that `schema` accepts. */
export function bodyRoute<Body>(
  method: Method,
  path: RegExp,
  schema: BodySchema<Body>,
  handle: Handler<Body>,
): JsonRoute {
  return {
    method,
    path,
    takesBody: true,
    handle: (request) => {
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) throw refused({ error: 'badRequest' });
      return handle({ ...request, body: parsed.data });
    },
  };
}

export interface JsonRoutesOptions {
  /** Every path below these belongs to the routes, so an unknown one gets their 404. */
  readonly prefixes: readonly string[];
  readonly routes: readonly JsonRoute[];
  /** Exact lowercase origins whose pages may use the routes; loopback `http` origins always may. */
  readonly origins: readonly string[];
  readonly trustForwardedFor: boolean;
  readonly log?: Log;
  /** A clock that never goes back, in milliseconds, for the rate limit. */
  readonly steadyNow?: () => number;
}

/**
 * The routes that know who asks: JSON in and out, credentials allowed, and only for the game's own
 * origins, unlike the public reads that answer everybody.
 */
export class JsonRoutes {
  private readonly origins: AllowedOrigins;
  private readonly limits: ClientLimits;
  private readonly log: Log;
  private readonly running = new Set<Promise<void>>();

  constructor(private readonly options: JsonRoutesOptions) {
    this.origins = new AllowedOrigins(options.origins);
    this.limits = new ClientLimits(options.steadyNow);
    this.log = options.log ?? (() => undefined);
  }

  /** Whether the path is below a prefix, or a route's own among paths that are somebody else's. */
  owns(path: string): boolean {
    const { prefixes, routes } = this.options;
    return (
      prefixes.some((prefix) => path.startsWith(prefix)) || routes.some((route) => route.path.test(path))
    );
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

  /** Waits until the requests in progress have their answers, so a stop cuts none that took effect. */
  async idle(): Promise<void> {
    await Promise.allSettled(this.running);
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const cors = this.origins.cors(request);
    try {
      if (cors === null) throw refused({ error: 'originNotAllowed' });
      const headers = { ...cors, 'access-control-allow-credentials': 'true' };
      if (request.method === 'OPTIONS') {
        await write(request, response, {
          status: NO_CONTENT,
          headers: { ...headers, ...PREFLIGHT_HEADERS },
        });
        return;
      }
      const answer = await this.dispatch(request);
      await write(request, response, { ...answer, headers: { ...headers, ...answer.headers } });
    } catch (error) {
      if (error instanceof AbortedError) {
        // The client went away mid-body: nobody is left to answer.
        response.destroy();
        return;
      }
      const known = error instanceof RefusedError;
      if (!known) this.log('request failed', { path: pathOf(request), error: errorMessage(error) });
      const { status, body, headers } = known ? error : refused({ error: 'internal' });
      const allowed = cors === null ? {} : { ...cors, 'access-control-allow-credentials': 'true' };
      await write(request, response, { status, body, headers: { ...allowed, ...headers } });
    }
  }

  private async dispatch(request: IncomingMessage): Promise<JsonAnswer> {
    const path = pathOf(request);
    const matching = this.options.routes.filter((route) => route.path.test(path));
    const route = matching.find(({ method }) => method === request.method);
    if (route === undefined) {
      if (matching.length === 0) throw refused({ error: 'notFound' });
      const allow = [...matching.map(({ method }) => method), 'OPTIONS'].join(', ');
      throw refused({ error: 'methodNotAllowed' }, { allow });
    }
    // A browser names the origin of every write, so a cookie without one comes from no page of ours.
    const { origin, cookie } = request.headers;
    if (route.method !== 'GET' && origin === undefined && cookie !== undefined) {
      throw refused({ error: 'originNotAllowed' });
    }
    const address = clientAddress(request, this.options.trustForwardedFor);
    if (route.method !== 'GET') this.limits.spend(this.limits.perClient(route.budget ?? WRITES, address));
    const params = route.path.exec(path)?.slice(1) ?? [];
    const body = route.takesBody ? await readJson(request) : undefined;
    return route.handle({ request, params, body, address });
  }
}

const PREFLIGHT_HEADERS = {
  'access-control-allow-methods': 'GET, POST, DELETE',
  'access-control-allow-headers': 'Content-Type, Authorization',
  'access-control-max-age': String(PREFLIGHT_MAX_AGE_SECONDS),
} as const;

/** The request's body as JSON. The JSON type also makes a browser ask before it sends one from another
 *  origin; the server's request timeout bounds how long the body may take. */
async function readJson(request: IncomingMessage): Promise<unknown> {
  const type = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
  if (type !== JSON_TYPE || request.headers['content-encoding'] !== undefined) {
    throw refused({ error: 'bodyNotJson' });
  }
  if (Number(request.headers['content-length'] ?? 0) > MAX_BODY_BYTES)
    throw refused({ error: 'bodyTooLarge' });
  let bytes: Buffer;
  try {
    bytes = await readLimited(request, MAX_BODY_BYTES);
  } catch (error) {
    throw error instanceof BodyTooLargeError ? refused({ error: 'bodyTooLarge' }) : error;
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw refused({ error: 'badRequest' });
  }
}

/** Sends the answer, never to be cached, and drops what is left of a body nobody read. Settles once the
 *  answer left the process or its client did. */
async function write(request: IncomingMessage, response: ServerResponse, answer: JsonAnswer): Promise<void> {
  if (response.destroyed) return;
  const text = answer.html ?? (answer.body === undefined ? null : JSON.stringify(answer.body));
  const bytes = text === null ? null : Buffer.from(text);
  const type = answer.html === undefined ? JSON_TYPE : 'text/html';
  response.writeHead(answer.status, {
    'cache-control': 'no-store',
    ...(bytes === null ? {} : { 'content-type': `${type}; charset=utf-8`, 'content-length': bytes.length }),
    ...answer.headers,
  });
  const left = new Promise<void>((resolve) => {
    response.once('finish', resolve).once('close', resolve);
  });
  if (bytes === null) response.end();
  else response.end(bytes);
  linger(request);
  await left;
}
