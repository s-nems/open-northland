import type { ReportPart } from '@open-northland/data';
import { ClientKeyring, type ClientKeys, NETWORK_LIMIT_FACTOR } from '../http/client-address.js';

const MS_PER_SECOND = 1000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface RateLimits {
  readonly ipReportsPerHour: number;
  readonly ipReportsPerDay: number;
  readonly ipAddendaPerHour: number;
  readonly uploadsPerHour: number;
  readonly uploadBytesPerHour: number;
  readonly ipUploadBytesPerHour: number;
}

/** Bytes counted at one time. */
interface Received {
  readonly time: number;
  readonly bytes: number;
}

/** Upload times and bytes of one sender, oldest first, as long as they fall in their longest window. */
interface SenderLog {
  readonly reports: number[];
  readonly addenda: number[];
  readonly received: Received[];
}

/** A refusal and how many whole seconds until a slot frees. */
export interface Limited {
  readonly retryAfterSeconds: number;
}

/**
 * Sliding-window upload limits in memory. Every time is the clock when it is recorded, so each list
 * stays in order. Only admitted uploads create entries, so the map holds at most a few entries per
 * client address or /56 an hour.
 */
export class ReportLimiter {
  private readonly keyring = new ClientKeyring();
  private readonly senders = new Map<string, SenderLog>();
  private readonly uploads: number[] = [];
  /** Bytes counted from all senders, oldest first. */
  private readonly received: Received[] = [];
  private lastSweep = 0;

  constructor(private readonly limits: RateLimits) {}

  senderKey(address: string): ClientKeys {
    return this.keyring.keysOf(address);
  }

  /** Before reading a body: refuses while a global hourly budget or the sender's limit for `part` or
   *  its share of the byte budget is spent, else takes a slot of each count at once, so concurrent
   *  uploads cannot pass them. The bytes count once read, so uploads in flight may overshoot a byte
   *  budget. */
  admit(sender: ClientKeys, part: ReportPart, now: number): Limited | null {
    this.sweep(now);
    prune(this.uploads, now - HOUR_MS);
    const tiers = this.tiersOf(sender);
    let wait =
      waitFor(this.uploads, this.limits.uploadsPerHour, HOUR_MS, now) ??
      bytesWait(this.received, this.limits.uploadBytesPerHour, now);
    for (const [key, factor] of tiers) {
      const known = this.senders.get(key);
      wait ??=
        known === undefined
          ? null
          : (this.partWait(known, part, factor, now) ??
            bytesWait(known.received, this.limits.ipUploadBytesPerHour * factor, now));
    }
    if (wait !== null) return wait;
    this.uploads.push(now);
    for (const [key] of tiers) this.logOf(key, part).push(now);
    return null;
  }

  /** Gives back the global upload slot `admit` took at `admittedAt`, for an upload refused or lost
   *  before anything was stored; the sender's slots stay spent. */
  refund(admittedAt: number): void {
    const index = this.uploads.lastIndexOf(admittedAt);
    if (index !== -1) this.uploads.splice(index, 1);
  }

  /** Counts bytes against the hourly budget and the sender's share of it: an upload's compressed
   *  body, read whole or cut at its limit, and what its files take beyond that. */
  countBytes(sender: ClientKeys, bytes: number, now: number): void {
    this.received.push({ time: now, bytes });
    for (const [key] of this.tiersOf(sender)) this.senderLog(key).received.push({ time: now, bytes });
  }

  /** An upload the server could not read or validate also spends the sender's slot for the other
   *  part, so a sender of garbage runs out soonest. */
  penalize(sender: ClientKeys, part: ReportPart, now: number): void {
    const other = part === 'report' ? 'addendum' : 'report';
    for (const [key] of this.tiersOf(sender)) this.logOf(key, other).push(now);
  }

  /** Each key of the sender and the multiple of the per-sender limits it may use. */
  private tiersOf(sender: ClientKeys): readonly (readonly [key: string, factor: number])[] {
    return sender.network === null
      ? [[sender.key, 1]]
      : [
          [sender.key, 1],
          [sender.network, NETWORK_LIMIT_FACTOR],
        ];
  }

  private partWait(sender: SenderLog, part: ReportPart, factor: number, now: number): Limited | null {
    if (part === 'addendum') {
      prune(sender.addenda, now - HOUR_MS);
      return waitFor(sender.addenda, this.limits.ipAddendaPerHour * factor, HOUR_MS, now);
    }
    prune(sender.reports, now - DAY_MS);
    return (
      waitFor(sender.reports, this.limits.ipReportsPerDay * factor, DAY_MS, now) ??
      waitFor(sender.reports, this.limits.ipReportsPerHour * factor, HOUR_MS, now)
    );
  }

  private logOf(key: string, part: ReportPart): number[] {
    const sender = this.senderLog(key);
    return part === 'report' ? sender.reports : sender.addenda;
  }

  private senderLog(key: string): SenderLog {
    let sender = this.senders.get(key);
    if (sender === undefined) {
      sender = { reports: [], addenda: [], received: [] };
      this.senders.set(key, sender);
    }
    return sender;
  }

  /** Drops senders whose every upload left its window; runs at most hourly. */
  private sweep(now: number): void {
    if (now - this.lastSweep < HOUR_MS) return;
    this.lastSweep = now;
    for (const [key, sender] of this.senders) {
      prune(sender.reports, now - DAY_MS);
      prune(sender.addenda, now - HOUR_MS);
      pruneBytes(sender.received, now);
      if (sender.reports.length + sender.addenda.length + sender.received.length === 0) {
        this.senders.delete(key);
      }
    }
  }
}

function prune(times: number[], since: number): void {
  let stale = 0;
  while (stale < times.length && (times[stale] ?? 0) <= since) stale++;
  times.splice(0, stale);
}

function pruneBytes(received: Received[], now: number): void {
  while ((received[0]?.time ?? now) <= now - HOUR_MS) received.shift();
}

/** The wait until the bytes counted in the last hour fall below `limit`, or null now. */
function bytesWait(received: Received[], limit: number, now: number): Limited | null {
  pruneBytes(received, now);
  let total = received.reduce((sum, { bytes }) => sum + bytes, 0);
  for (const { time, bytes } of received) {
    if (total < limit) break;
    total -= bytes;
    if (total < limit) return waitUntil(time + HOUR_MS, now);
  }
  return null;
}

/** The wait until `times` holds fewer than `limit` entries newer than `window`, or null now. */
function waitFor(times: readonly number[], limit: number, window: number, now: number): Limited | null {
  const inWindow = times.filter((time) => time > now - window);
  if (inWindow.length < limit) return null;
  return waitUntil((inWindow[inWindow.length - limit] ?? now) + window, now);
}

function waitUntil(freesAt: number, now: number): Limited {
  return { retryAfterSeconds: Math.max(1, Math.ceil((freesAt - now) / MS_PER_SECOND)) };
}
