import type { WireFrame } from '@open-northland/net-protocol';
import { orderBytes } from '../order-bytes.js';

/** Retention budgets are deployment limits, independent of room speed and client cooperation. */
export const MAX_HISTORY_BYTES = 16 * 1024 * 1024;
/** Leave room for empty clock frames and seat handovers while a requested snapshot is in flight. */
export const MAX_COMMAND_HISTORY_BYTES = 12 * 1024 * 1024;
/** The most the frames from before the snapshot may take: a player whose link drops is a few seconds of
 *  frames behind, and the clock waits for it from there. */
export const MAX_RETURN_BYTES = MAX_COMMAND_HISTORY_BYTES / 2;
export const MAX_HISTORY_AGE_MS = 10 * 60_000;
const HISTORY_REFRESH_BYTES = MAX_HISTORY_BYTES / 2;
export const HISTORY_REFRESH_AGE_MS = MAX_HISTORY_AGE_MS / 2;
/** Conservatively charges each gesture for its sequence wrapper and a whole frame header. Empty
 * frames and trusted seat handovers use the recovery store's separate headroom. */
export const COMMAND_HISTORY_OVERHEAD_BYTES = 128;

export interface CachedSnapshot {
  readonly tick: number;
  readonly from: string;
  readonly bytes: string;
}

/** Bytes of orders the history still takes: of all players together, and of one of them. */
export interface HistoryRoom {
  readonly all: number;
  readonly own: number;
}

interface RetainedFrame {
  readonly frame: WireFrame;
  readonly bytes: number;
  /** What each seat's orders in the frame are charged; none where nobody shares the space. */
  readonly orders: readonly (readonly [seat: number, bytes: number])[];
  readonly recordedAt: number;
}

/** The cached snapshot and an uninterrupted replay after it, bounded before admitting each frame, and the
 *  frames before it that a player's own world may still need. */
export class CatchUpStore {
  private readonly frames: RetainedFrame[] = [];
  /** How many of `frames` the snapshot covers. */
  private covered = 0;
  private coveredBytes = 0;
  private cached: CachedSnapshot | null = null;
  /** The size of the frames after the snapshot. */
  private retainedBytes = 0;
  /** What the orders in them are charged, by seat; empty where nobody shares the space. */
  private readonly seatBytes = new Map<number, number>();
  /** Every world that may come back stands at this tick or later. */
  private neededAfter = Number.POSITIVE_INFINITY;
  private readonly shareBytes: number;

  /** Each of the `sharers` has an equal part of the space for orders and can take no more. With fewer than two,
   *  orders take the space as they come. */
  constructor(sharers = 0) {
    this.shareBytes = sharers < 2 ? Number.POSITIVE_INFINITY : MAX_COMMAND_HISTORY_BYTES / sharers;
  }

  get snapshot(): CachedSnapshot | null {
    return this.cached;
  }

  get bytes(): number {
    return this.retainedBytes;
  }

  roomFor(seat: number): HistoryRoom {
    return {
      all: Math.max(0, MAX_COMMAND_HISTORY_BYTES - this.retainedBytes),
      own: Math.max(0, this.shareBytes - (this.seatBytes.get(seat) ?? 0)),
    };
  }

  needsRefresh(now: number): boolean {
    if (this.retainedBytes >= HISTORY_REFRESH_BYTES || this.age(now) >= HISTORY_REFRESH_AGE_MS) return true;
    for (const bytes of this.seatBytes.values()) if (bytes >= this.shareBytes / 2) return true;
    return false;
  }

  expired(now: number): boolean {
    return this.age(now) >= MAX_HISTORY_AGE_MS;
  }

  record(frame: WireFrame, now: number): boolean {
    const bytes = Buffer.byteLength(JSON.stringify(frame));
    if (this.expired(now) || this.retainedBytes + bytes > MAX_HISTORY_BYTES) return false;
    const orders = this.shareBytes === Number.POSITIVE_INFINITY ? [] : ordersOf(frame);
    this.frames.push({ frame, bytes, orders, recordedAt: now });
    this.retainedBytes += bytes;
    for (const [seat, charged] of orders) this.seatBytes.set(seat, (this.seatBytes.get(seat) ?? 0) + charged);
    return true;
  }

  framesAfter(tick: number): readonly WireFrame[] | null {
    const first = this.frames[0]?.frame.tick ?? (this.cached === null ? 1 : this.cached.tick + 1);
    if (tick + 1 < first) return null;
    // Retained ticks are ordered. A recent reconnect or save needs only the tail, not a scan of
    // every frame since the last snapshot.
    let low = 0;
    let high = this.frames.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      const held = this.frames[middle];
      if (held !== undefined && held.frame.tick <= tick) low = middle + 1;
      else high = middle;
    }
    return this.frames.slice(low).map(({ frame }) => frame);
  }

  cache(snapshot: CachedSnapshot, replaceSameTick = false): boolean {
    if (this.cached !== null && snapshot.tick < this.cached.tick) return false;
    const newer = this.cached === null || snapshot.tick > this.cached.tick;
    // Only an invalidated cache may be corrected at the same tick; late duplicates cannot undo it.
    if (!newer && !replaceSameTick) return false;
    this.cached = snapshot;
    if (!newer) return false;
    this.cover(snapshot.tick);
    this.dropUnneeded();
    return true;
  }

  /** Every world that may come back stands at `tick` or later: only the snapshot needs what is before. */
  release(tick: number): void {
    this.neededAfter = tick;
    this.dropUnneeded();
  }

  /** The frames up to `tick` no longer count toward the budgets. */
  private cover(tick: number): void {
    for (;;) {
      const next = this.frames[this.covered];
      if (next === undefined || next.frame.tick > tick) return;
      this.covered++;
      this.coveredBytes += next.bytes;
      this.retainedBytes -= next.bytes;
      for (const [seat, charged] of next.orders) {
        const left = (this.seatBytes.get(seat) ?? 0) - charged;
        if (left > 0) this.seatBytes.set(seat, left);
        else this.seatBytes.delete(seat);
      }
    }
  }

  private dropUnneeded(): void {
    let dropped = 0;
    for (; dropped < this.covered; dropped++) {
      const oldest = this.frames[dropped];
      if (oldest === undefined) break;
      if (oldest.frame.tick > this.neededAfter && this.coveredBytes <= MAX_RETURN_BYTES) break;
      this.coveredBytes -= oldest.bytes;
    }
    if (dropped === 0) return;
    this.frames.splice(0, dropped);
    this.covered -= dropped;
  }

  private age(now: number): number {
    const first = this.frames[this.covered];
    return first === undefined ? 0 : now - first.recordedAt;
  }
}

/** The relay's own commands are charged to nobody. */
function ordersOf({ commands }: WireFrame): RetainedFrame['orders'] {
  const charged = new Map<number, number>();
  for (const { envelope } of commands) {
    if (envelope.origin !== 'player') continue;
    const bytes = orderBytes(envelope) + COMMAND_HISTORY_OVERHEAD_BYTES;
    charged.set(envelope.player, (charged.get(envelope.player) ?? 0) + bytes);
  }
  return [...charged];
}
