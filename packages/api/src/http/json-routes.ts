import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import type { RequestError } from '@open-northland/data';
import { errorMessage, type Log } from '../log.js';
import { AbortedError, BodyTooLargeError, linger, readLimited } from './body.js';
import { clientAddress } from './client-address.js';
import { AllowedOrigins } from './origins.js';
import { pathOf } from './response.js';

const JSON_TYPE = 'application/json';
const KIB = 1024;
/** Enough for any form a person fills in. */
const MAX_BODY_BYTES = 16 * KIB;
const PREFLIGHT_MAX_AGE_SECONDS = 86_400;
export const OK = 200;
export const NO_CONTENT = 204;

/** The status each shared refusal answers with. */
export const REQUEST_ERROR_STATUS: Readonly<Record<RequestError['error'], number>> = {
  badRequest: 400,
  signedOut: 401,
  originNotAllowed: 403,
  notFound: 404,
  methodNotAllowed: 405,
  bodyTooLarge: 413,
  bodyNotJson: 415,
  rateLimited: 429,
  internal: 500,
  busy: 503,
};

/** A route's refusal: thrown anywhere below a handler, sent as `{ error: <code>, ...values }`. */
export class RefusedError extends Error {
  constructor(
    readonly status: number,
    readonly body: { readonly error: string },
    readonly headers: OutgoingHttpHeaders = {},
  ) {
    super(body.error);
  }
}

export function refused(body: RequestError, headers: OutgoingHttpHeaders = {}): RefusedError {
  const retry = 'retryAfterSeconds' in body ? { 'retry-after': String(body.retryAfterSeconds) } : {};
  return new RefusedError(REQUEST_ERROR_STATUS[body.error], body, { ...retry, ...headers });
}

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
}

/**
 * The routes that know who asks: JSON in and out, credentials allowed, and only for the game's own
 * origins, unlike the public reads that answer everybody.
 */
export class JsonRoutes {
  private readonly origins: AllowedOrigins;
  private readonly log: Log;
  private readonly running = new Set<Promise<void>>();

  constructor(private readonly options: JsonRoutesOptions) {
    this.origins = new AllowedOrigins(options.origins);
    this.log = options.log ?? (() => undefined);
  }

  owns(path: string): boolean {
    return this.options.prefixes.some((prefix) => path.startsWith(prefix));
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

  /** Waits for the requests in progress, so what they use can be closed after them. */
  async idle(): Promise<void> {
    await Promise.allSettled(this.running);
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const cors = this.origins.cors(request);
    try {
      if (cors === null) throw refused({ error: 'originNotAllowed' });
      const headers = { ...cors, 'access-control-allow-credentials': 'true' };
      if (request.method === 'OPTIONS') {
        write(request, response, { status: NO_CONTENT, headers: { ...headers, ...PREFLIGHT_HEADERS } });
        return;
      }
      const answer = await this.dispatch(request);
      write(request, response, { ...answer, headers: { ...headers, ...answer.headers } });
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
      write(request, response, { status, body, headers: { ...allowed, ...headers } });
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
    return route.handle({
      request,
      params: route.path.exec(path)?.slice(1) ?? [],
      body: route.takesBody ? await readJson(request) : undefined,
      address: clientAddress(request, this.options.trustForwardedFor),
    });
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

/** Sends the answer, never to be cached, and drops what is left of a body nobody read. */
function write(request: IncomingMessage, response: ServerResponse, answer: JsonAnswer): void {
  if (response.destroyed) return;
  const bytes = answer.body === undefined ? null : Buffer.from(JSON.stringify(answer.body));
  response.writeHead(answer.status, {
    'cache-control': 'no-store',
    ...(bytes === null
      ? {}
      : { 'content-type': `${JSON_TYPE}; charset=utf-8`, 'content-length': bytes.length }),
    ...answer.headers,
  });
  if (bytes === null) response.end();
  else response.end(bytes);
  linger(request);
}
