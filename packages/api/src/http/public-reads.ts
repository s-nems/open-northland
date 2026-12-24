import type { IncomingMessage, ServerResponse } from 'node:http';
import { jsonBody } from '../catalog/snapshot.js';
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
}

/**
 * Reads that are the same for everybody: open to every origin, without credentials, cached by `ETag`.
 * The refusals carry the codes of the routes that do know who asks.
 */
export class PublicReads {
  constructor(private readonly options: PublicReadsOptions) {}

  owns(path: string): boolean {
    return path.startsWith(this.options.prefix);
  }

  /** Answers a `GET` or a `HEAD`. */
  async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const body = jsonBody(await this.answer(request));
      const cache = `public, max-age=${this.options.maxAgeSeconds}`;
      send(request, response, OK, body, { ...V1_HEADERS, 'cache-control': cache });
    } catch (error) {
      if (!(error instanceof RefusedError)) throw error;
      const headers = { ...V1_HEADERS, 'cache-control': 'no-store' };
      send(request, response, error.status, jsonBody(error.body), headers);
    }
  }

  private answer(request: IncomingMessage): unknown {
    const path = pathOf(request);
    for (const read of this.options.reads) {
      const match = read.path.exec(path);
      if (match !== null) {
        const query = new URLSearchParams((request.url ?? '').slice(path.length));
        return read.answer(match.slice(1), query);
      }
    }
    throw refused({ error: 'notFound' });
  }
}
