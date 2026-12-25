import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { constants, createGunzip, createGzip } from 'node:zlib';
import { rankedOverUnplayed } from '@open-northland/data';
import { clientAddress } from '../../http/client-address.js';
import { ClientLimits } from '../../http/client-limits.js';
import type { PublicStream } from '../../http/public-reads.js';
import type { Budget } from '../../http/rate-limiter.js';
import { refused } from '../../http/refusal.js';
import { holds, V1_HEADERS } from '../../http/response.js';
import { codeOf, errorMessage, type Log } from '../../log.js';
import type { Match, Matches } from '../matches.js';
import { publicView, RecordingLines } from './recording-lines.js';
import type { RecordingStore } from './recording-store.js';

/** Bumped when `publicView` shows a stored recording in another way, so no cache keeps the old one. */
const VIEW_VERSION = 1;
const DOWNLOADS: Budget = { name: 'replays', amount: 60, windowMs: 10 * 60_000 };
const MOST_AT_ONCE = 8;
const MOST_PER_CLIENT = 2;
const BUSY_SECONDS = 2;
/** A reader slower than this holds a place somebody else waits for. */
const DEADLINE_MS = 5 * 60_000;
const CHUNK_BYTES = 64 * 1024;
/** Half the time of zlib's default for a few percent more bytes. */
const GZIP_LEVEL = 3;
/** The client went away. */
const LEFT = ['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'EPIPE'];
const OK = 200;
const NOT_MODIFIED = 304;

export interface PublicReplaysOptions {
  readonly matches: Matches;
  readonly recordings: RecordingStore;
  readonly trustForwardedFor: boolean;
  readonly steadyNow: () => number;
  readonly log: Log;
}

/**
 * A match's recording for everybody, made from the stored one while it is sent: a rename, a hidden chat or a
 * deleted account shows at once, and no second copy of anybody's words lies on the disk. That costs a pass of
 * zlib each way in Node's worker threads and memory for one line, whatever the length of the match.
 */
export class PublicReplays {
  private readonly limits: ClientLimits;
  private readonly active = new Map<string, number>();
  private running = 0;

  constructor(private readonly options: PublicReplaysOptions) {
    this.limits = new ClientLimits(options.steadyNow);
  }

  readonly read: PublicStream = {
    path: /^\/v1\/ranked\/matches\/([^/]+)\/replay$/,
    send: ([id = ''], request, response) => this.send(id, request, response),
  };

  private async send(id: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { matches, recordings, trustForwardedFor, log } = this.options;
    const match = matches.byId(id);
    if (match === null || match.recording === null || rankedOverUnplayed(match)) {
      throw refused({ error: 'notFound' });
    }
    const headers = {
      ...V1_HEADERS,
      // Asked again each time, because the names may have changed; mostly answered with a 304.
      'cache-control': 'public, no-cache',
      'content-type': 'application/gzip',
      'content-disposition': `attachment; filename="${match.id}.jsonl.gz"`,
      'x-content-type-options': 'nosniff',
      etag: etagOf(match),
    };
    if (holds(request, headers.etag)) {
      response.writeHead(NOT_MODIFIED, headers).end();
      return;
    }
    const claims = this.limits.perClient(DOWNLOADS, clientAddress(request, trustForwardedFor));
    this.limits.spend(claims);
    const client = claims[0]?.key ?? '';
    if (this.running >= MOST_AT_ONCE || (this.active.get(client) ?? 0) >= MOST_PER_CLIENT) {
      throw refused({ error: 'busy', retryAfterSeconds: BUSY_SECONDS });
    }
    this.enter(client, 1);
    try {
      const file = await recordings.read(match);
      if (file === null) throw refused({ error: 'notFound' });
      try {
        response.writeHead(OK, headers);
        if (request.method === 'HEAD') {
          response.end();
          return;
        }
        await pipeline(
          file.createReadStream({ autoClose: false, highWaterMark: CHUNK_BYTES }),
          // A recording cut short with its relay is good up to where it ends.
          createGunzip({ finishFlush: constants.Z_SYNC_FLUSH, chunkSize: CHUNK_BYTES }),
          new RecordingLines(match.id, publicView(match)),
          createGzip({ level: GZIP_LEVEL, chunkSize: CHUNK_BYTES }),
          response,
          { signal: AbortSignal.timeout(DEADLINE_MS) },
        );
      } catch (error) {
        // The pipeline broke the connection, so nobody takes a part for the whole.
        response.destroy();
        if (!LEFT.includes(codeOf(error))) log('replay not sent', { match: id, error: errorMessage(error) });
      } finally {
        await file.close();
      }
    } finally {
      this.enter(client, -1);
    }
  }

  private enter(client: string, change: 1 | -1): void {
    this.running += change;
    const active = (this.active.get(client) ?? 0) + change;
    if (active === 0) this.active.delete(client);
    else this.active.set(client, active);
  }
}

/** Names all the answer is made of, so it stays while nothing of that changes. */
function etagOf({ recording, chatHidden, players }: Match): string {
  const parts = [
    VIEW_VERSION,
    recording?.sha256,
    chatHidden,
    players.map(({ account, name }) => [account, name]),
  ];
  return `"${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}"`;
}
