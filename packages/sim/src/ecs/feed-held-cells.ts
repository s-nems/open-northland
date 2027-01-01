import type { ChangeFeed } from './change-feed.js';
import { EMPTY_BLOCK, PAGE_BITS, PAGE_MASK, PAGE_SIZE, PagedBlocks, type PageTable } from './paged-blocks.js';
import { onStepCacheRelease } from './step-caches.js';
import type { Component, Entity, World } from './world.js';

/** The per-cell columns of a {@link FeedHeldCells} owner. */
export interface HeldColumns {
  /** Whether `cell` holds an answer. A cell of {@link EMPTY_BLOCK} never does. */
  isHeld(cell: number): boolean;
  /** Mark `cell` as holding no answer. */
  clear(cell: number): void;
  /** Make room for `capacity` blocks of {@link PAGE_SIZE} cells, keeping the cells held so far. */
  grow(capacity: number): void;
}

/**
 * Cells for answers an owner derives per entity and holds until a write its change feed logs names the
 * entity. The cells share 64-id pages as the component stores do, so the memory follows the pages of the
 * entities held rather than every id ever allocated. An entity that holds none of the watched components
 * is never named by a write, not even when destroyed, so its answer must not be held.
 */
export class FeedHeldCells {
  private readonly blocks: PagedBlocks;
  private pages: PageTable;

  constructor(
    private readonly feed: ChangeFeed,
    private readonly columns: HeldColumns,
  ) {
    this.blocks = new PagedBlocks((capacity) => columns.grow(capacity));
    this.pages = this.blocks.pages;
  }

  /** The cell of `e`, once the writes logged since the last call forgot theirs. While `e` holds no answer
   *  it may be a cell of {@link EMPTY_BLOCK}, which never holds one. */
  cellOf(e: Entity): number {
    if (this.feed.pending) this.forgetWritten();
    return ((this.pages[e >>> PAGE_BITS] as number) << PAGE_BITS) | (e & PAGE_MASK);
  }

  /** The cell `e`'s answer is written to, counted held. Taking a block may grow the owner's columns. */
  hold(e: Entity): number {
    const page = e >>> PAGE_BITS;
    const block = this.blocks.acquire(page);
    this.pages = this.blocks.pages;
    this.blocks.retain(block);
    return (block << PAGE_BITS) | (e & PAGE_MASK);
  }

  forEachHeld(visit: (e: Entity, cell: number) => void): void {
    this.blocks.forEachPage((page, block) => {
      for (let offset = 0; offset < PAGE_SIZE; offset++) {
        const cell = (block << PAGE_BITS) | offset;
        if (this.columns.isHeld(cell)) visit(((page << PAGE_BITS) | offset) as Entity, cell);
      }
    });
  }

  /** Forget every entity a write named since the last call; an overflowed feed forgets all. */
  private forgetWritten(): void {
    if (this.feed.drain(this.forget)) {
      const held: Entity[] = [];
      this.forEachHeld((e) => held.push(e));
      for (const e of held) this.forget(e);
    }
  }

  private readonly forget = (e: Entity): void => {
    const page = e >>> PAGE_BITS;
    const block = this.blocks.blockOf(page);
    if (block === EMPTY_BLOCK) return;
    const cell = (block << PAGE_BITS) | (e & PAGE_MASK);
    if (!this.columns.isHeld(cell)) return;
    this.columns.clear(cell);
    this.blocks.release(page, block);
  };
}

/** `next`, a column grown for {@link HeldColumns.grow}, holding `column`'s cells. */
export function grown<A extends Int32Array | Uint8Array>(column: A, next: A): A {
  next.set(column);
  return next;
}

/** A table that holds answers over one world's change feed: {@link FeedHeldCells} and their columns. */
export interface FeedHeldTable {
  readonly feed: ChangeFeed;
  /** A message per held answer that differs from a fresh derivation. */
  verify(): string[];
}

/**
 * Per world and key (a content set), the table `create` builds over the world's one change feed of
 * `inputs`, registered with the world's cache verifiers as `name`. Another key starts an empty table over
 * the same feed. The table asked last answers the next ask of its world and key without the weak-map
 * lookup; the strong reference keeps that world alive until another is asked or its step caches are let
 * go. Made once per module, never per world.
 */
export class FeedHeldTables<K, T extends FeedHeldTable> {
  private readonly tables = new WeakMap<World, { key: K; table: T }>();
  private lastWorld: World | undefined;
  private lastKey: K | undefined;
  private lastTable: T | undefined;

  constructor(
    private readonly name: string,
    private readonly inputs: readonly Component<unknown>[],
    private readonly create: (world: World, key: K, feed: ChangeFeed) => T,
  ) {
    onStepCacheRelease((released) => {
      if (released !== this.lastWorld) return;
      this.lastWorld = undefined;
      this.lastKey = undefined;
      this.lastTable = undefined;
    });
  }

  of(world: World, key: K): T {
    const last = this.lastTable;
    if (world === this.lastWorld && key === this.lastKey && last !== undefined) return last;
    return this.lookUp(world, key);
  }

  private lookUp(world: World, key: K): T {
    let held = this.tables.get(world);
    if (held === undefined) {
      world.registerCacheVerifier(this.name, () => this.tables.get(world)?.table.verify() ?? []);
    }
    if (held === undefined || held.key !== key) {
      const feed = held?.table.feed ?? world.watchChanges(this.inputs, this.inputs);
      feed.drain(ignore);
      held = { key, table: this.create(world, key, feed) };
      this.tables.set(world, held);
    }
    this.lastWorld = world;
    this.lastKey = key;
    this.lastTable = held.table;
    return held.table;
  }
}

function ignore(): void {}
