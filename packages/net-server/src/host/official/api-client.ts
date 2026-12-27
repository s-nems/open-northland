import { createHash, type KeyObject, sign } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import {
  MAX_OFFICIAL_ANSWER_BYTES,
  OFFICIAL_HEADERS,
  OFFICIAL_RECORDING_TYPE,
  OFFICIAL_REFUSALS,
  officialRefusalOf,
  officialSignedText,
} from '@open-northland/net-protocol';
import type { OfficialConfig } from '../config.js';

/** How long the server has for a whole exchange. */
export interface ApiPatience {
  readonly answerMs: number;
  readonly uploadMs: number;
}

/** The server may be an ocean away and its connection new; a slow link takes minutes over a recording. */
const PATIENCE: ApiPatience = { answerMs: 10_000, uploadMs: 5 * 60_000 };
const JSON_TYPE = 'application/json';
/** The one answer that says the server took a request. Any other may be a proxy's, a page of status 200 too. */
const TAKEN = { POST: 200, PUT: 204 } as const;
type Method = keyof typeof TAKEN;
const MAX_REASON_LENGTH = 200;

/** What to do about a request that failed: send it again later, tell the server of the match first, or
 *  give it up. */
export type Remedy = (typeof OFFICIAL_REFUSALS)[keyof typeof OFFICIAL_REFUSALS];

export type ApiAnswer<T> =
  | { readonly ok: true; readonly body: T }
  | { readonly ok: false; readonly remedy: Remedy; readonly reason: string };

/** An answer that names its own failure: the server, or something in front of it, did not take the request. */
class Refused extends Error {
  constructor(
    readonly remedy: Remedy,
    reason: string,
  ) {
    super(reason);
  }
}

interface Content {
  readonly type: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly body: () => Buffer<ArrayBuffer> | ReadableStream;
}

/**
 * The relay's way to the accounts server. Every request is signed with the relay's key and has a time limit,
 * every answer a size limit and a strict parser, and whatever goes wrong comes back as an answer: a call
 * never rejects.
 */
export class OfficialApi {
  /** How far the server's clock is ahead of this one, as its last answer showed. */
  private clockAhead = 0;
  private readonly open = new Set<AbortController>();
  private closed = false;

  constructor(
    private readonly config: Pick<OfficialConfig, 'api' | 'id'>,
    private readonly key: KeyObject,
    /** Unix epoch milliseconds. */
    private readonly wallClock: () => number = Date.now,
    private readonly patience: ApiPatience = PATIENCE,
  ) {}

  /** The server's clock, in Unix epoch milliseconds. */
  serverNow(): number {
    return this.onServerClock(this.wallClock());
  }

  /** A moment of this relay's clock as the server's clock shows it. */
  onServerClock(ownTime: number): number {
    return Math.max(0, Math.round(ownTime + this.clockAhead));
  }

  /** A moment of the server's clock as this relay's clock shows it. */
  onOwnClock(serverTime: number): number {
    return Math.max(0, Math.round(serverTime - this.clockAhead));
  }

  /** Send `body` as JSON and read the answer with `parse`. */
  ask<T>(method: Method, path: string, body: object, parse: (body: unknown) => T): Promise<ApiAnswer<T>> {
    const bytes = Buffer.from(JSON.stringify(body));
    const content: Content = {
      type: JSON_TYPE,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      bytes: bytes.length,
      body: () => bytes,
    };
    return this.answered(this.patience.answerMs, async (signal) => {
      const sentAt = this.wallClock();
      const response = await this.send(method, path, content, signal);
      this.learnClock(response.headers.get(OFFICIAL_HEADERS.time), sentAt);
      return parse(await answerOf(method, response));
    });
  }

  /** Send the recording at `file`, which is read as it goes out and never held whole. */
  upload(path: string, file: string): Promise<ApiAnswer<null>> {
    return this.answered(this.patience.uploadMs, async (signal) => {
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(file, { signal })) hash.update(chunk);
      const content: Content = {
        type: OFFICIAL_RECORDING_TYPE,
        sha256: hash.digest('hex'),
        bytes: (await stat(file)).size,
        body: () => Readable.toWeb(createReadStream(file, { signal })) as ReadableStream,
      };
      // An upload may take minutes, so its answer's time tells nothing of the clocks.
      await answerOf('PUT', await this.send('PUT', path, content, signal));
      return null;
    });
  }

  /** Give up what is under way; nothing is sent from here on. */
  close(): void {
    this.closed = true;
    for (const controller of this.open) controller.abort(new Error('the relay is stopping'));
  }

  private async answered<T>(
    timeoutMs: number,
    exchange: (signal: AbortSignal) => Promise<T>,
  ): Promise<ApiAnswer<T>> {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error(`no answer within ${timeoutMs} ms`)),
      timeoutMs,
    );
    this.open.add(controller);
    try {
      if (this.closed) throw new Error('the relay is stopping');
      return { ok: true, body: await exchange(controller.signal) };
    } catch (err) {
      const remedy = err instanceof Refused ? err.remedy : 'later';
      return { ok: false, remedy, reason: causeOf(err).slice(0, MAX_REASON_LENGTH) };
    } finally {
      clearTimeout(timer);
      this.open.delete(controller);
      // A request that failed early leaves the recording it was to send open.
      controller.abort();
    }
  }

  private send(
    method: Method,
    path: string,
    { type, sha256, bytes, body }: Content,
    signal: AbortSignal,
  ): Promise<Response> {
    const time = this.serverNow();
    const { api, id: relay } = this.config;
    const text = officialSignedText({ method, path, time, sha256, relay });
    const init = {
      method,
      headers: {
        accept: JSON_TYPE,
        'content-type': type,
        'content-length': String(bytes),
        [OFFICIAL_HEADERS.relay]: relay,
        [OFFICIAL_HEADERS.time]: String(time),
        [OFFICIAL_HEADERS.sha256]: sha256,
        [OFFICIAL_HEADERS.signature]: sign(null, Buffer.from(text), this.key).toString('base64url'),
      },
      body: body(),
      // A redirect would take a signed body to an address nobody configured.
      redirect: 'manual' as const,
      signal,
      // Node wants the word for a streamed body: it goes out whole before the answer is read.
      duplex: 'half' as const,
    };
    return fetch(`${api}${path}`, init);
  }

  /** The server stamped its answer at some moment between the sending and now: halfway is the best guess. */
  private learnClock(stamp: string | null, sentAt: number): void {
    const time = stamp === null || !/^\d+$/.test(stamp) ? Number.NaN : Number(stamp);
    if (!Number.isSafeInteger(time)) return;
    this.clockAhead = time - (sentAt + this.wallClock()) / 2;
  }
}

/** The body of the server's answer to a request it took, as JSON. */
async function answerOf(method: Method, response: Response): Promise<unknown> {
  const answer = jsonOf(await readCapped(response, MAX_OFFICIAL_ANSWER_BYTES));
  if (response.status === TAKEN[method]) return answer;
  const code = officialRefusalOf(answer);
  throw code === null
    ? new Refused('later', `the server answered ${response.status}`)
    : new Refused(OFFICIAL_REFUSALS[code], code);
}

async function readCapped(response: Response, maxBytes: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (response.body === null) return Buffer.alloc(0);
  // Leaving the loop early cancels the rest of the body.
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new Error(`the server's answer is over ${maxBytes} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The body as JSON; null for an empty one and for text that is no JSON, which no parser takes. */
function jsonOf(bytes: Buffer): unknown {
  try {
    return bytes.length === 0 ? null : JSON.parse(bytes.toString());
  } catch {
    return null;
  }
}

/** `fetch` says only that it failed; its cause says why. */
function causeOf(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  return err.cause instanceof Error ? err.cause.message : err.message;
}
