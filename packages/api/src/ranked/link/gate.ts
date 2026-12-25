import { type KeyObject, verify } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  OFFICIAL_CLOCK_TOLERANCE_MS,
  OFFICIAL_HEADERS,
  officialSignedText,
} from '@open-northland/net-protocol';
import { type Budget, RateLimiter } from '../../http/rate-limiter.js';
import type { Log } from '../../log.js';
import { linkRefused, retryLater } from './refusals.js';
import { type OfficialRelay, publicKeyOf } from './relays.js';

/** Above what a busy relay sends: a sync a second is a fifth of it, and the most that news can make of them, four
 *  a second, leaves room for its matches. */
const RELAY_CALLS: Budget = { name: 'relay', amount: 3000, windowMs: 10 * 60_000 };
/** A relay under a wrong key or clock tries on; one line a minute says so. */
const COMPLAINTS: Budget = { name: 'complaint', amount: 1, windowMs: 60_000 };
const TIME = /^\d{1,15}$/;
const SHA256 = /^[a-f0-9]{64}$/;

/** A request whose sender is known. Its body still has to match `sha256`. */
export interface SignedCall {
  readonly relay: OfficialRelay;
  readonly sha256: string;
}

export interface RelayGateOptions {
  readonly relays: readonly OfficialRelay[];
  /** Epoch milliseconds. */
  readonly now: () => number;
  /** A clock that never goes back, in milliseconds. */
  readonly steadyNow: () => number;
  readonly log: Log;
}

/**
 * Tells the operator's own relays from everybody else, by their signature over the request's headers and
 * before a byte of its body is read. A request passes that comes again within the tolerance, or after newer
 * ones: no route may take lasting harm from it.
 */
export class RelayGate {
  private readonly known: ReadonlyMap<string, { readonly relay: OfficialRelay; readonly key: KeyObject }>;
  private readonly limiter: RateLimiter;

  constructor(private readonly options: RelayGateOptions) {
    this.known = new Map(
      options.relays.map((relay) => [relay.id, { relay, key: publicKeyOf(relay.publicKey) }]),
    );
    this.limiter = new RateLimiter(options.steadyNow);
  }

  admit(request: IncomingMessage): SignedCall {
    const read = (name: string): string => String(request.headers[name] ?? '');
    const id = read(OFFICIAL_HEADERS.relay);
    const time = read(OFFICIAL_HEADERS.time);
    const sha256 = read(OFFICIAL_HEADERS.sha256);
    const signer = this.known.get(id);
    // Strangers learn nothing about which relays there are, and leave no trace in the log.
    if (signer === undefined || !TIME.test(time) || !SHA256.test(sha256)) throw linkRefused('relayRefused');
    const text = officialSignedText({
      method: request.method ?? '',
      path: request.url ?? '',
      time: Number(time),
      sha256,
      relay: id,
    });
    const signature = Buffer.from(read(OFFICIAL_HEADERS.signature), 'base64url');
    if (!verify(null, Buffer.from(text), signer.key, signature)) {
      this.complain(id, 'signature');
      throw linkRefused('relayRefused');
    }
    const aheadMs = Number(time) - this.options.now();
    if (Math.abs(aheadMs) > OFFICIAL_CLOCK_TOLERANCE_MS) {
      this.complain(id, 'clock', { aheadMs });
      throw linkRefused('clockOff');
    }
    const wait = this.limiter.take([{ budget: RELAY_CALLS, key: id }]);
    if (wait !== null) throw retryLater('rateLimited', wait);
    return { relay: signer.relay, sha256 };
  }

  private complain(relay: string, reason: string, fields: Record<string, unknown> = {}): void {
    if (this.limiter.take([{ budget: COMPLAINTS, key: `${relay} ${reason}` }]) !== null) return;
    this.options.log('relay refused', { relay, reason, ...fields });
  }
}
