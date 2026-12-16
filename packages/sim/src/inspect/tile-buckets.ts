/** An axis-aligned box in fractional tile units, both ends inclusive. */
export interface TileBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Bucket side in tiles. Approximation: a 1080p viewport with its sprite margin overlaps a few dozen
 *  buckets and a developed map fills several hundred; any similar power of two works. */
export const TILE_BUCKET_SIZE = 8;

/** Bucket key packing `bx * stride + by`, collision-free while `|by| < stride / 2`: a map of 2^17 tile
 *  rows, far past any decoded map. */
const KEY_STRIDE = 1 << 15;

interface BucketRecord<T> {
  readonly id: number;
  item: T;
  key: number;
  /** Position inside its bucket array, for the swap-pop removal. */
  slot: number;
}

/**
 * Items keyed by id and bucketed by a fractional tile position, retained across updates: a box query
 * walks only the buckets it overlaps, so its cost follows the box and the items in it, not the map.
 * Query order is arbitrary; a consumer that needs a stable order sorts the result. An item placed with a
 * reach may stand that many tiles from its position (a walker along the leg its `Position` read view
 * announces), so every query widens by the largest reach placed so far.
 */
export class TileBuckets<T> {
  private readonly records = new Map<number, BucketRecord<T>>();
  private readonly buckets = new Map<number, BucketRecord<T>[]>();
  private reach = 0;

  get size(): number {
    return this.records.size;
  }

  has(id: number): boolean {
    return this.records.has(id);
  }

  get(id: number): T | undefined {
    return this.records.get(id)?.item;
  }

  /** Place `item` under `id` at the tile position, moving it when `id` sits in another bucket. */
  set(id: number, item: T, tileX: number, tileY: number, reach = 0): void {
    if (reach > this.reach) this.reach = reach;
    const key = bucketKey(tileX, tileY);
    const held = this.records.get(id);
    if (held === undefined) {
      const record: BucketRecord<T> = { id, item, key, slot: 0 };
      this.records.set(id, record);
      this.insert(record, key);
      return;
    }
    this.rekey(held, item, key);
  }

  /** {@link set} for an id already held, a no-op for any other: a caller walking every touched item
   *  needs no membership test first. */
  move(id: number, item: T, tileX: number, tileY: number, reach = 0): void {
    const held = this.records.get(id);
    if (held === undefined) return;
    if (reach > this.reach) this.reach = reach;
    this.rekey(held, item, bucketKey(tileX, tileY));
  }

  /**
   * Hand `move` each of a delta's new objects these buckets hold: `nexts` lists the new objects and
   * `current` holds every item by id. Buckets holding fewer items than the run read their own off
   * `current`, a table read per held item; larger ones look up each of the run. `move` may re-place
   * the item it is handed.
   */
  eachHeld(
    nexts: readonly (T & { readonly id: number })[],
    current: readonly (T | undefined)[],
    move: (next: T) => void,
  ): void {
    if (this.records.size < nexts.length) {
      for (const record of this.records.values()) {
        const next = current[record.id];
        if (next !== undefined && next !== record.item) move(next);
      }
      return;
    }
    for (const next of nexts) if (this.records.has(next.id)) move(next);
  }

  delete(id: number): boolean {
    const held = this.records.get(id);
    if (held === undefined) return false;
    this.removeFromBucket(held);
    this.records.delete(id);
    return true;
  }

  /** Every item that may stand inside `box`: a superset by up to one bucket and the largest reach on each
   *  side, so the caller still tests each item. Appends to `out` and returns it. */
  within(box: TileBox, out: T[] = []): T[] {
    this.collect(box, out, out.length);
    return out;
  }

  /** {@link within} written over `out` from `start` instead of appended, returning the end: `out` keeps
   *  its capacity from call to call, and its slots past the end hold whatever an earlier call left. */
  collect(box: TileBox, out: T[], start = 0): number {
    // A box holding no tile stays empty whatever the reach.
    if (box.minX > box.maxX || box.minY > box.maxY) return start;
    const reach = this.reach;
    const bx0 = Math.floor((box.minX - reach) / TILE_BUCKET_SIZE);
    const bx1 = Math.floor((box.maxX + reach) / TILE_BUCKET_SIZE);
    const by0 = Math.floor((box.minY - reach) / TILE_BUCKET_SIZE);
    const by1 = Math.floor((box.maxY + reach) / TILE_BUCKET_SIZE);
    let end = start;
    // Cost is min(box, population): a see-everything box must not scan its own empty area, so past the
    // populated-bucket count the walk flips to the buckets.
    if ((bx1 - bx0 + 1) * (by1 - by0 + 1) > this.buckets.size) {
      for (const [key, bucket] of this.buckets) {
        const bx = Math.round(key / KEY_STRIDE); // exact: |by| < KEY_STRIDE / 2
        const by = key - bx * KEY_STRIDE;
        if (bx < bx0 || bx > bx1 || by < by0 || by > by1) continue;
        for (const record of bucket) out[end++] = record.item;
      }
      return end;
    }
    for (let bx = bx0; bx <= bx1; bx++) {
      for (let by = by0; by <= by1; by++) {
        const bucket = this.buckets.get(bx * KEY_STRIDE + by);
        if (bucket === undefined) continue;
        for (const record of bucket) out[end++] = record.item;
      }
    }
    return end;
  }

  /** Where these buckets place an item otherwise than `other` does, or null: the same items under the
   *  same ids in the same buckets, whatever order their history left inside a bucket. */
  differenceFrom(other: TileBuckets<T>): string | null {
    if (this.records.size !== other.records.size)
      return `size ${this.records.size} against ${other.records.size}`;
    let bucketed = 0;
    for (const bucket of this.buckets.values()) bucketed += bucket.length;
    if (bucketed !== this.records.size) return `${bucketed} bucketed against ${this.records.size} held`;
    for (const [id, record] of this.records) {
      const theirs = other.records.get(id);
      if (theirs === undefined || theirs.item !== record.item) return `id ${id}`;
      if (theirs.key !== record.key || this.buckets.get(record.key)?.[record.slot] !== record) {
        return `id ${id}'s bucket`;
      }
    }
    return null;
  }

  private rekey(held: BucketRecord<T>, item: T, key: number): void {
    held.item = item;
    if (held.key !== key) {
      this.removeFromBucket(held);
      this.insert(held, key);
    }
  }

  private insert(record: BucketRecord<T>, key: number): void {
    let bucket = this.buckets.get(key);
    if (bucket === undefined) {
      bucket = [];
      this.buckets.set(key, bucket);
    }
    record.key = key;
    record.slot = bucket.length;
    bucket.push(record);
  }

  private removeFromBucket(record: BucketRecord<T>): void {
    const bucket = this.buckets.get(record.key);
    if (bucket === undefined) return; // unreachable: every record sits in its keyed bucket
    const last = bucket.pop();
    if (last !== undefined && last !== record) {
      bucket[record.slot] = last;
      last.slot = record.slot;
    }
    if (bucket.length === 0) this.buckets.delete(record.key); // an emptied bucket must not linger
  }
}

/** Whether {@link TileBuckets.collect} over `box` reaches an item at this tile position: a reader that
 *  filters its own short list keeps the same edge as the bucket query. */
export function bucketsReach(box: TileBox, tileX: number, tileY: number): boolean {
  const bx = Math.floor(tileX / TILE_BUCKET_SIZE);
  const by = Math.floor(tileY / TILE_BUCKET_SIZE);
  return (
    bx >= Math.floor(box.minX / TILE_BUCKET_SIZE) &&
    bx <= Math.floor(box.maxX / TILE_BUCKET_SIZE) &&
    by >= Math.floor(box.minY / TILE_BUCKET_SIZE) &&
    by <= Math.floor(box.maxY / TILE_BUCKET_SIZE)
  );
}

function bucketKey(tileX: number, tileY: number): number {
  return Math.floor(tileX / TILE_BUCKET_SIZE) * KEY_STRIDE + Math.floor(tileY / TILE_BUCKET_SIZE);
}
