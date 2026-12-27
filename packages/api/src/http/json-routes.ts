import type { IncomingMessage, ServerResponse } from 'node:http';
import { errorMessage, type Log } from '../log.js';
import { answerJson, InFlight, type JsonAnswer, NO_CONTENT, readCapped } from './answering.js';
import { clientAddress } from './client-address.js';
import { ClientLimits } from './client-limits.js';
import { AllowedOrigins } from './origins.js';
import type { Budget } from './rate-limiter.js';
import { refused } from './refusal.js';
import { pathOf } from './response.js';

const JSON_TYPE = 'application/json';
const KIB = 1024;
/** Enough for any form a person fills in. */
const MAX_BODY_BYTES = 16 * KIB;
const PREFLIGHT_MAX_AGE_SECONDS = 86_400;
/** Everything one client writes, counted before its body is read. */
const WRITES: Budget = { name: 'writes', amount: 600, windowMs: 10 * 60_000 };

export interface JsonRequest<Body> {
  readonly request: IncomingMessage;
  /** What the groups of the route's path matched. */
  readonly params: readonly string[];
  readonly body: Body;
  /** The client's address, for rate limits only: never stored or logged. */
  readonly address: string;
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
  private readonly inFlight = new InFlight();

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
    const cors = this.origins.cors(request);
    const headers = cors === null ? {} : { ...cors, 'access-control-allow-credentials': 'true' };
    await this.inFlight.run(
      answerJson(request, response, {
        handle: async () => {
          if (cors === null) throw refused({ error: 'originNotAllowed' });
          if (request.method === 'OPTIONS') return { status: NO_CONTENT, headers: PREFLIGHT_HEADERS };
          return this.dispatch(request);
        },
        headers: () => headers,
        failed: (error) => {
          this.log('request failed', { path: pathOf(request), error: errorMessage(error) });
          return refused({ error: 'internal' });
        },
      }),
    );
  }

  idle(): Promise<void> {
    return this.inFlight.idle();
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
 *  origin. */
async function readJson(request: IncomingMessage): Promise<unknown> {
  const type = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
  if (type !== JSON_TYPE || request.headers['content-encoding'] !== undefined) {
    throw refused({ error: 'bodyNotJson' });
  }
  const bytes = await readCapped(request, MAX_BODY_BYTES, () => refused({ error: 'bodyTooLarge' }));
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw refused({ error: 'badRequest' });
  }
}
