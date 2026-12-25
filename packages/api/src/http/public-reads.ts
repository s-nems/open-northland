import type { IncomingMessage, ServerResponse } from 'node:http';
import { jsonBody } from '../catalog/snapshot.js';
import { clientAddress } from './client-address.js';
import { ClientLimits } from './client-limits.js';
import type { Budget } from './rate-limiter.js';
import { RefusedError, refused } from './refusal.js';
import { pathOf, send, V1_HEADERS } from './response.js';

const OK = 200;

/** One read: what its path's groups matched and its query in, the JSON answer out. It refuses by throwing
 *  `refused(...)`. */
export interface PublicRead {
  readonly path: RegExp;
  readonly answer: (params: readonly string[], query: URLSearchParams) => unknown;
}

export interface PublicReadsOptions {
  /** Every path below it belongs to the reads, so an unknown one gets their 404. */
  readonly prefix: string;
  readonly reads: readonly PublicRead[];
  /** How long a client may show an answer without asking whether it changed. */
  readonly maxAgeSeconds: number;
  /** What one client may ask for, whatever comes of it. */
  readonly budget: Budget;
  readonly trustForwardedFor: boolean;
  /** A clock that never goes back, in milliseconds. */
  readonly steadyNow?: () => number;
}

/**
 * Reads that are the same for everybody: open to every origin, without credentials, cached by `ETag`.
 * The refusals carry the codes of the routes that do know who asks.
 */
export class PublicReads {
  private readonly limits: ClientLimits;

  constructor(private readonly options: PublicReadsOptions) {
    this.limits = new ClientLimits(options.steadyNow);
  }

  owns(path: string): boolean {
    return path.startsWith(this.options.prefix);
  }

  /** Answers a `GET` or a `HEAD`. */
  async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = pathOf(request);
    try {
      const { budget, trustForwardedFor } = this.options;
      this.limits.spend(this.limits.perClient(budget, clientAddress(request, trustForwardedFor)));
      const { read, params } = this.find(path);
      const query = new URLSearchParams((request.url ?? '').slice(path.length));
      const body = jsonBody(await read.answer(params, query));
      const cache = `public, max-age=${this.options.maxAgeSeconds}`;
      send(request, response, OK, body, { ...V1_HEADERS, 'cache-control': cache });
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      const retry = error.headers['retry-after'];
      const headers = {
        ...V1_HEADERS,
        'cache-control': 'no-store',
        ...(retry === undefined ? {} : { 'retry-after': String(retry) }),
      };
      send(request, response, error.status, jsonBody(error.body), headers);
    }
  }

  private find(path: string): {
    readonly read: PublicRead;
    readonly params: readonly string[];
  } {
    for (const read of this.options.reads) {
      const match = read.path.exec(path);
      if (match !== null) return { read, params: match.slice(1) };
    }
    throw refused({ error: 'notFound' });
  }
}
