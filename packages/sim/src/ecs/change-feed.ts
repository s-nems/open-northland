import { BIT_MASK, WORD_SHIFT } from '../core/bit-words.js';
import type { Component, Entity } from './component.js';

/** Distinct pending entities past which a feed drops them and reports overflow, so a feed nobody
 *  drains any more stops growing and a reader that falls this far behind rebuilds. */
export const CHANGE_FEED_LIMIT = 1 << 16;

/** Entries a fresh feed buffer holds before its first doubling. */
const INITIAL_FEED_CAPACITY = 64;

/**
 * The entities whose membership or in-place value in any watched store changed since the last
 * {@link drain}, in one log across the stores, so a view that reads several stores asks one question
 * instead of comparing each store's generation. Each pending entity is held once, at its first write
 * since the last drain: a bitset by entity id drops every later write. Entries live in two typed
 * buffers that swap on drain and keep their capacity, so a steady writer allocates nothing per tick.
 */
export class ChangeFeed {
  /** The registry whose deferred writes this feed must take before a read; null for a feed its owner
   *  records directly. */
  constructor(private readonly registry: ChangeFeeds | null = null) {}

  private entities = new Int32Array(INITIAL_FEED_CAPACITY);
  /** The last drained buffer, emptied and reused by the next drain. */
  private spare = new Int32Array(INITIAL_FEED_CAPACITY);
  private count = 0;
  /** One bit per entity id, set while the entity is in {@link entities}; grown to the largest id. */
  private held = new Uint32Array(0);
  private overflowed = false;

  record(entity: Entity): void {
    const word = entity >>> WORD_SHIFT;
    const bit = 1 << (entity & BIT_MASK);
    const held = this.held;
    // A word past the bitset reads `undefined`, which holds no bit.
    if ((held[word] as number) & bit) return;
    const count = this.count;
    if (word >= held.length || count === this.entities.length || this.overflowed) {
      this.recordSlow(entity);
      return;
    }
    held[word] = (held[word] as number) | bit;
    this.entities[count] = entity;
    this.count = count + 1;
  }

  /** {@link record} for a feed that overflowed or must first grow a buffer. */
  private recordSlow(entity: Entity): void {
    if (this.overflowed) return;
    const word = entity >>> WORD_SHIFT;
    if (word >= this.held.length) this.held = grownBits(this.held, word);
    const count = this.count;
    if (count >= CHANGE_FEED_LIMIT) {
      this.lose();
      return;
    }
    this.held[word] = (this.held[word] as number) | (1 << (entity & BIT_MASK));
    if (count === this.entities.length) this.entities = grown(this.entities);
    this.entities[count] = entity;
    this.count = count + 1;
  }

  /** Forget the entries, marking the feed overflowed: its reader can no longer replay them. */
  lose(): void {
    this.registry?.handOver();
    this.release(this.entities, this.count);
    this.overflowed = true;
    this.count = 0;
  }

  get pending(): boolean {
    this.registry?.handOver();
    return this.overflowed || this.count > 0;
  }

  /** Whether `entity` is pending: recorded since the last drain, or any entity after an overflow. */
  has(entity: Entity): boolean {
    this.registry?.handOver();
    if (this.overflowed) return true;
    const word = entity >>> WORD_SHIFT;
    return word < this.held.length && ((this.held[word] as number) & (1 << (entity & BIT_MASK))) !== 0;
  }

  /** Hand every recorded entity to `visit` without draining, for a verifier that must tell a known
   *  pending change from staleness. Returns true instead when entries were lost to an overflow. */
  peek(visit: (entity: Entity) => void): boolean {
    this.registry?.handOver();
    if (!this.overflowed) for (let i = 0; i < this.count; i++) visit(this.entities[i] as Entity);
    return this.overflowed;
  }

  /** Hand every recorded entity to `consume` once, in first-write order, and empty the feed. A write
   *  `consume` causes lands in the next drain. Returns true instead when entries were lost to an
   *  overflow, so the reader must rebuild from the stores. */
  drain(consume: (entity: Entity) => void): boolean {
    this.registry?.handOver();
    const { entities, count, overflowed } = this;
    this.entities = this.spare;
    this.spare = entities;
    this.count = 0;
    this.overflowed = false;
    this.release(entities, count);
    if (!overflowed) for (let i = 0; i < count; i++) consume(entities[i] as Entity);
    return overflowed;
  }

  private release(entities: Int32Array, count: number): void {
    const held = this.held;
    for (let i = 0; i < count; i++) {
      const e = entities[i] as number;
      const word = e >>> WORD_SHIFT;
      held[word] = (held[word] as number) & ~(1 << (e & BIT_MASK));
    }
  }
}

function grown(buffer: Int32Array<ArrayBuffer>): Int32Array<ArrayBuffer> {
  const next = new Int32Array(Math.min(buffer.length * 2, CHANGE_FEED_LIMIT));
  next.set(buffer);
  return next;
}

function grownBits(bits: Uint32Array<ArrayBuffer>, word: number): Uint32Array<ArrayBuffer> {
  const next = new Uint32Array(Math.max(word + 1, bits.length * 2));
  next.set(bits);
  return next;
}

const NO_FEEDS: ReadonlySet<ChangeFeed> = new Set();
const NO_WATCHERS: readonly ChangeFeed[] = [];

/** A deferred write's kind, the low bit of its code beside the component id. */
const MEMBERSHIP_WRITE = 0;
const VALUE_WRITE = 1;
const WRITE_KIND_BITS = 1;
/** Numbers per deferred write in the log: its code, then its entity. */
const DEFERRED_WRITE_STRIDE = 2;
const ENTITY_OF_WRITE = 1;

/** Each component's watching feeds, indexed by {@link Component.id}. */
export class ChangeFeeds {
  private readonly membership: Array<ChangeFeed[] | undefined> = [];
  private readonly values: Array<ChangeFeed[] | undefined> = [];
  /** While {@link defer} holds them, the watched writes in order: each write's component id and kind as
   *  one code, then its entity. */
  private deferred: number[] | null = null;
  /** The log a hand-over emptied, reused by the next one. */
  private spareLog: number[] = [];
  private deferrals = 0;

  watch(
    feed: ChangeFeed,
    membership: readonly Component<unknown>[],
    values: readonly Component<unknown>[],
  ): void {
    // A feed records only the writes made after it starts watching.
    this.handOver();
    for (const c of membership) addFeed(this.membership, c, feed);
    for (const c of values) addFeed(this.values, c, feed);
  }

  membershipChanged(component: Component<unknown>, entity: Entity): void {
    const feeds = this.membership[component.id];
    if (feeds === undefined) return;
    if (this.deferred === null) recordAll(feeds, entity);
    else this.deferred.push((component.id << WRITE_KIND_BITS) | MEMBERSHIP_WRITE, entity);
  }

  valueWritten(component: Component<unknown>, entity: Entity): void {
    const feeds = this.values[component.id];
    if (feeds === undefined) return;
    if (this.deferred === null) recordAll(feeds, entity);
    else this.deferred.push((component.id << WRITE_KIND_BITS) | VALUE_WRITE, entity);
  }

  /** {@link valueWritten} for every feed but `unheard`. */
  valueWrittenPast(component: Component<unknown>, entity: Entity, unheard: ChangeFeed): void {
    const feeds = this.values[component.id];
    if (feeds === undefined) return;
    for (let i = 0; i < feeds.length; i++) {
      const feed = feeds[i];
      if (feed !== unheard) feed?.record(entity);
    }
  }

  /** A bulk fill that names no entity, such as a restore, invalidates every feed watching `component`. */
  storeReplaced(component: Component<unknown>): void {
    for (const feed of this.membership[component.id] ?? []) feed.lose();
    for (const feed of this.values[component.id] ?? []) feed.lose();
  }

  /** Hold the watched writes from now on, until the matching {@link resume}; a feed read meanwhile takes
   *  them first. */
  defer(): void {
    this.deferrals++;
    this.deferred ??= [];
  }

  /** Hand the held writes over, and once every deferral resumed record each write as it comes again. */
  resume(): void {
    this.handOver();
    if (--this.deferrals === 0) this.deferred = null;
  }

  /**
   * Record the held writes into their feeds, leaving the deferral on. A feed whose writes include more
   * distinct entities of one store than {@link CHANGE_FEED_LIMIT} would overflow on them in order, so it
   * overflows at once instead; every other feed records them in write order.
   */
  handOver(): void {
    const writes = this.deferred;
    if (writes === null || writes.length === 0) return;
    // Swapped out first: a feed's own overflow hands over again, which must find nothing left.
    this.deferred = this.spareLog;
    const overflowing =
      writes.length > DEFERRED_WRITE_STRIDE * CHANGE_FEED_LIMIT ? this.overflowingFeeds(writes) : NO_FEEDS;
    overflowing.forEach((feed) => {
      feed.lose();
    });
    /** Per write code, the feeds left to record its writes. */
    const recording: Array<readonly ChangeFeed[] | undefined> = [];
    for (let at = 0; at < writes.length; at += DEFERRED_WRITE_STRIDE) {
      const code = writes[at] as number;
      let feeds = recording[code];
      if (feeds === undefined) {
        const watching = this.feedsOf(code) ?? NO_WATCHERS;
        feeds = overflowing.size === 0 ? watching : watching.filter((feed) => !overflowing.has(feed));
        recording[code] = feeds;
      }
      const entity = writes[at + ENTITY_OF_WRITE] as Entity;
      for (let i = 0; i < feeds.length; i++) (feeds[i] as ChangeFeed).record(entity);
    }
    writes.length = 0;
    this.spareLog = writes;
  }

  /** The feeds `writes` holds more distinct entities of one store for than a feed keeps. */
  private overflowingFeeds(writes: readonly number[]): ReadonlySet<ChangeFeed> {
    const overflowing = new Set<ChangeFeed>();
    const codes = new Set<number>();
    for (let at = 0; at < writes.length; at += DEFERRED_WRITE_STRIDE) codes.add(writes[at] as number);
    const seen = new DistinctEntities();
    codes.forEach((code) => {
      const feeds = this.feedsOf(code);
      if (feeds !== undefined && seen.count(writes, code) > CHANGE_FEED_LIMIT)
        for (const feed of feeds) overflowing.add(feed);
    });
    return overflowing;
  }

  private feedsOf(code: number): ChangeFeed[] | undefined {
    const id = code >>> WRITE_KIND_BITS;
    return (code & VALUE_WRITE) === VALUE_WRITE ? this.values[id] : this.membership[id];
  }
}

/** Counts the distinct entities of one write code in a deferred write log, a bit per entity id. */
class DistinctEntities {
  private bits = new Uint32Array(0);

  count(writes: readonly number[], code: number): number {
    let distinct = 0;
    for (let at = 0; at < writes.length; at += DEFERRED_WRITE_STRIDE) {
      if (writes[at] !== code) continue;
      const entity = writes[at + ENTITY_OF_WRITE] as number;
      const word = entity >>> WORD_SHIFT;
      if (word >= this.bits.length) this.bits = grownBits(this.bits, word);
      const bit = 1 << (entity & BIT_MASK);
      if (((this.bits[word] as number) & bit) !== 0) continue;
      this.bits[word] = (this.bits[word] as number) | bit;
      distinct++;
    }
    for (let at = 0; at < writes.length; at += DEFERRED_WRITE_STRIDE) {
      if (writes[at] !== code) continue;
      const entity = writes[at + ENTITY_OF_WRITE] as number;
      this.bits[entity >>> WORD_SHIFT] = 0;
    }
    return distinct;
  }
}

function addFeed(
  byId: Array<ChangeFeed[] | undefined>,
  component: Component<unknown>,
  feed: ChangeFeed,
): void {
  const feeds = byId[component.id];
  if (feeds === undefined) byId[component.id] = [feed];
  else feeds.push(feed);
}

/** Indexed rather than `for...of`: every tracked write world-wide passes through here. */
function recordAll(feeds: readonly ChangeFeed[] | undefined, entity: Entity): void {
  if (feeds === undefined) return;
  for (let i = 0; i < feeds.length; i++) feeds[i]?.record(entity);
}
