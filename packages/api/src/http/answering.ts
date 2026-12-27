import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import { AbortedError, BodyTooLargeError, linger, readLimited } from './body.js';
import { RefusedError } from './refusal.js';

export const OK = 200;
export const NO_CONTENT = 204;

export interface JsonAnswer {
  readonly status: number;
  /** Sent as JSON; left out for an empty answer. */
  readonly body?: unknown;
  /** Sent in place of JSON, for an address the browser itself opens. */
  readonly html?: string;
  readonly headers?: OutgoingHttpHeaders;
}

/** The requests being answered. */
export class InFlight {
  private readonly running = new Set<Promise<void>>();

  async run(answering: Promise<void>): Promise<void> {
    this.running.add(answering);
    try {
      await answering;
    } finally {
      this.running.delete(answering);
    }
  }

  /** Waits until the requests in progress have their answers, so a stop cuts none that took effect. */
  async idle(): Promise<void> {
    await Promise.allSettled(this.running);
  }
}

export interface Answering {
  /** It refuses by throwing a `RefusedError`. */
  readonly handle: () => Promise<JsonAnswer>;
  /** What goes with every answer, asked for as it leaves. */
  readonly headers: () => OutgoingHttpHeaders;
  /** Logs any other error and says what the client is told of it. */
  readonly failed: (error: unknown) => RefusedError;
}

/** Sends what `handle` answers or refuses. Settles once that left the process or its client did. */
export async function answerJson(
  request: IncomingMessage,
  response: ServerResponse,
  { handle, headers, failed }: Answering,
): Promise<void> {
  const send = (answer: JsonAnswer): Promise<void> =>
    writeJson(request, response, answer, { ...headers(), ...answer.headers });
  try {
    await send(await handle());
  } catch (error) {
    // The client went away mid-body: nobody is left to answer.
    if (error instanceof AbortedError) response.destroy();
    else await send(error instanceof RefusedError ? error : failed(error));
  }
}

/** The request's body, or the refusal `tooLarge` for more than `maxBytes`. The server's request timeout bounds
 *  how long it may take. */
export async function readCapped(
  request: IncomingMessage,
  maxBytes: number,
  tooLarge: () => RefusedError,
): Promise<Buffer> {
  if (Number(request.headers['content-length'] ?? 0) > maxBytes) throw tooLarge();
  try {
    return await readLimited(request, maxBytes);
  } catch (error) {
    throw error instanceof BodyTooLargeError ? tooLarge() : error;
  }
}

/** Sends an answer, never to be cached, and drops what is left of a body nobody read. */
async function writeJson(
  request: IncomingMessage,
  response: ServerResponse,
  { status, body, html }: JsonAnswer,
  headers: OutgoingHttpHeaders,
): Promise<void> {
  if (response.destroyed) return;
  const text = html ?? (body === undefined ? null : JSON.stringify(body));
  const bytes = text === null ? null : Buffer.from(text);
  const type = html === undefined ? 'application/json' : 'text/html';
  response.writeHead(status, {
    'cache-control': 'no-store',
    ...(bytes === null ? {} : { 'content-type': `${type}; charset=utf-8`, 'content-length': bytes.length }),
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
