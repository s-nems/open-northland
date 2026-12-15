import type { Entity } from './component.js';
import { ComponentStore } from './component-store.js';

/** Words the buffer starts with and never shrinks below. */
const INITIAL_WORDS = 1024;
/** Free room a repack must leave, as a share of the live words, for it to pack in place: a quarter
 *  makes a repack pay for at least a quarter of its copy in writes before the next one. */
const SLACK_SHARE = 0.25;
/** A grown buffer's size over the words it must hold, so churn after growth packs in place. */
const GROWTH = 2;
/** Each list's first word holds its length, the second its entity. */
const LENGTH_WORD = 0;
const ENTITY_WORD = 1;
const HEADER_WORDS = 2;

/**
 * Per entity, one list of int32 values (or an int32 brand such as a node id) packed into a shared buffer
 * as `[length, entity, ...values]`, instead of an array object per entity: a derived view holding a short
 * list per standing resource keeps tens of thousands of them. A replaced or deleted list leaves dead words
 * behind; running out of room repacks the live lists, in place while they leave the slack free.
 */
export class EntityIntLists<V extends number = number> {
  private words = new Int32Array(INITIAL_WORDS);
  private end = 0;
  private liveWords = 0;
  /** Each list's start by entity: a store rather than a `Map`, whose lookup a capture per standing
   *  resource would pay for every view built. */
  private starts = new ComponentStore<number>();

  get size(): number {
    return this.starts.size;
  }

  has(e: Entity): boolean {
    return this.starts.has(e);
  }

  /** Hold the first `length` of `values` as `e`'s list, replacing the one it held. */
  set(e: Entity, values: ArrayLike<V>, length = values.length): void {
    this.delete(e);
    const need = length + HEADER_WORDS;
    if (this.end + need > this.words.length) this.makeRoom(need);
    const { words } = this;
    const start = this.end;
    words[start + LENGTH_WORD] = length;
    words[start + ENTITY_WORD] = e;
    for (let i = 0; i < length; i++) words[start + HEADER_WORDS + i] = values[i] as number;
    this.end += need;
    this.liveWords += need;
    this.starts.set(e, start);
  }

  delete(e: Entity): boolean {
    const start = this.starts.get(e);
    if (start === undefined) return false;
    this.liveWords -= (this.words[start + LENGTH_WORD] as number) + HEADER_WORDS;
    this.starts.delete(e);
    return true;
  }

  /** Copy `e`'s list into `out`, resized to it; false, leaving `out` empty, when `e` holds none. */
  read(e: Entity, out: V[]): boolean {
    out.length = 0;
    const start = this.starts.get(e);
    if (start === undefined) return false;
    const { words } = this;
    const from = start + HEADER_WORDS;
    const to = from + (words[start + LENGTH_WORD] as number);
    for (let k = from; k < to; k++) out.push(words[k] as V);
    return true;
  }

  clear(): void {
    this.starts = new ComponentStore<number>();
    this.end = 0;
    this.liveWords = 0;
  }

  /** Pack the live lists, in buffer order, with room for `need` more words plus slack: in place while
   *  they fit, so churn reuses the buffer, else into a buffer grown to `GROWTH` times what they need.
   *  A list is live while its entity's start names it; an in-place copy only ever moves a list towards
   *  the front, over words already packed or dead. */
  private makeRoom(need: number): void {
    const required = this.liveWords + need;
    const old = this.words;
    if (this.liveWords === this.end) {
      // No dead words: the lists already lie packed, so growing copies the buffer and keeps every start.
      this.words = new Int32Array(Math.max(INITIAL_WORDS, Math.ceil(required * GROWTH)));
      this.words.set(old.subarray(0, this.end));
      return;
    }
    const words =
      required * (1 + SLACK_SHARE) <= old.length
        ? old
        : new Int32Array(Math.max(INITIAL_WORDS, Math.ceil(required * GROWTH)));
    let end = 0;
    const { starts } = this;
    for (let start = 0; start < this.end; ) {
      const stop = start + (old[start + LENGTH_WORD] as number) + HEADER_WORDS;
      const e = old[start + ENTITY_WORD] as Entity;
      if (starts.get(e) === start) {
        starts.set(e, end);
        if (words === old) words.copyWithin(end, start, stop);
        else words.set(old.subarray(start, stop), end);
        end += stop - start;
      }
      start = stop;
    }
    this.words = words;
    this.end = end;
  }
}
