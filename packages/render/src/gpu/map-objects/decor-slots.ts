import type { TextureSource } from 'pixi.js';
import { halfCellToScreenX, halfCellToScreenY } from '../../data/projection/index.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import type { MapObjectSprite } from './map-object-sprite.js';

/** What every decor row of one object type and state draws: the parts of its sprite all such rows
 *  share. */
export interface DecorLook {
  readonly source: TextureSource;
  readonly frames: readonly AtlasFrame[];
  readonly shadow?: MapObjectSprite['shadow'];
  readonly seeThrough?: true;
  readonly groundPass?: true;
  readonly environmentSway?: number;
  readonly grounded?: true;
}

/**
 * A flat decor object on node `(hx, hy)` of the half-cell lattice, held by the layer as numbers until
 * its block batches: the sprite it stands for is its look drawn at that node's screen point, scale 1.
 * Only plain decor is a row: no one-shot clip and no light.
 */
export interface DecorRow {
  readonly look: DecorLook;
  readonly hx: number;
  readonly hy: number;
  readonly phase: number;
  /** World px; 0 on level ground. */
  readonly lift: number;
  /** Undefined on unshaded ground. */
  readonly brightness: number | undefined;
  /** `0xRRGGBB`; undefined for none. */
  readonly tint: number | undefined;
}

/** A row's place in the layer, which the caller keeps to move or remove it. */
export type DecorHandle = number;

/** How a row a layer holds stands to a row of the same object on the same node: drawing the same, to be
 *  moved to the other's lift, shade and tint, or to be replaced by it. */
export type RowLikeness = 'same' | 'moved' | 'other';

/** The sprite `row` stands for: the fields a loader's sprite of the same object holds. */
export function spriteOfRow(row: DecorRow): MapObjectSprite {
  return spriteOf(row.look, row.hx, row.hy, row.phase, row.lift, row.brightness, row.tint);
}

/** The sprite of a row of `look` on node `(hx, hy)`. */
function spriteOf(
  look: DecorLook,
  hx: number,
  hy: number,
  phase: number,
  lift: number,
  brightness: number | undefined,
  tint: number | undefined,
): MapObjectSprite {
  const sprite: { -readonly [K in keyof MapObjectSprite]: MapObjectSprite[K] } = {
    x: halfCellToScreenX(hx, hy),
    y: halfCellToScreenY(hy),
    source: look.source,
    frames: look.frames,
    scale: 1,
    decor: true,
    phase,
  };
  if (look.shadow !== undefined) sprite.shadow = look.shadow;
  if (look.environmentSway !== undefined) sprite.environmentSway = look.environmentSway;
  if (look.seeThrough !== undefined) sprite.seeThrough = look.seeThrough;
  if (look.groundPass !== undefined) sprite.groundPass = look.groundPass;
  if (look.grounded !== undefined) sprite.grounded = look.grounded;
  if (lift !== 0) sprite.lift = lift;
  if (brightness !== undefined) sprite.brightness = brightness;
  if (tint !== undefined) sprite.tint = tint;
  return sprite;
}

export function isDecorRow(entry: MapObjectSprite | DecorRow): entry is DecorRow {
  return 'look' in entry;
}

/** No slot: the end of a list, or a slot not waiting in one. */
export const NO_SLOT = -1;
/** A row's tint column where it has none: a tint is `0xRRGGBB`, never negative. */
const NO_TINT = -1;
const INITIAL_CAPACITY = 1024;
/** How much the columns grow when full: a large map's rows fill millions of slots, so a doubling would
 *  leave up to as many empty. */
const GROWTH = 1.25;
/** The largest node coordinate and look id a slot's 16-bit columns hold: a map's half-cell lattice is
 *  at most 3000 nodes a side. */
const MAX_NODE = 0xffff;
const MAX_LOOK = 0xffff;

const FREE = 0;
const ROW = 1;
const SPRITE = 2;
type SlotKind = typeof FREE | typeof ROW | typeof SPRITE;

/** A block's waiting decor: its slots in paint order, linked through {@link DecorSlots}. */
export interface SlotList {
  head: number;
  tail: number;
  count: number;
}

export const emptySlotList = (): SlotList => ({ head: NO_SLOT, tail: NO_SLOT, count: 0 });

/**
 * The layer's decor as columns, one slot per object: a {@link DecorRow}'s numbers, or a sprite added
 * while its block waits, which keeps its place among the rows. A slot waits in one block's list, in
 * paint order, until the block batches; a row keeps its slot after, with the sprite it batched as.
 */
export class DecorSlots {
  private capacity = 0;
  /** Slots ever handed out; a freed one joins the free list. */
  private high = 0;
  private freeHead = NO_SLOT;
  private kind = new Uint8Array(0);
  private hx = new Uint16Array(0);
  private hy = new Uint16Array(0);
  private phase = new Int32Array(0);
  private tint = new Int32Array(0);
  private look = new Uint16Array(0);
  private lift = new Float64Array(0);
  /** NaN where a row has none. Single precision, as the batch attribute that draws it is. */
  private brightness = new Float32Array(0);
  private prev = new Int32Array(0);
  private next = new Int32Array(0);
  /** Each slot's sprite: a sprite slot's own, or the one a row batched as; undefined for a waiting row. */
  private readonly sprites: (MapObjectSprite | undefined)[] = [];
  private readonly looks: DecorLook[] = [];
  private readonly lookIds = new Map<DecorLook, number>();

  /** A slot holding `row`'s numbers. */
  addRow(row: DecorRow): number {
    if (row.hx > MAX_NODE || row.hy > MAX_NODE) throw new Error(`decor row on node (${row.hx}, ${row.hy})`);
    let look = this.lookIds.get(row.look);
    if (look === undefined) {
      look = this.looks.length;
      if (look > MAX_LOOK) throw new Error(`decor rows of more than ${MAX_LOOK + 1} looks`);
      this.looks.push(row.look);
      this.lookIds.set(row.look, look);
    }
    const slot = this.take(ROW);
    this.write(slot, row);
    this.look[slot] = look;
    return slot;
  }

  /** A slot standing for `sprite`, which keeps its place in a waiting list. */
  addSprite(sprite: MapObjectSprite): number {
    const slot = this.take(SPRITE);
    this.sprites[slot] = sprite;
    return slot;
  }

  free(slot: number): void {
    this.kind[slot] = FREE;
    this.sprites[slot] = undefined;
    this.next[slot] = this.freeHead;
    this.freeHead = slot;
  }

  isRow(slot: number): boolean {
    return this.kind[slot] === ROW;
  }

  /** The sprite slot `slot` stands for, or the sprite row `slot` batched as; undefined for a waiting
   *  row. */
  spriteOf(slot: number): MapObjectSprite | undefined {
    return this.sprites[slot];
  }

  /** Point sprite slot `slot`, or batched row `slot`, at `sprite`. */
  setSprite(slot: number, sprite: MapObjectSprite): void {
    this.sprites[slot] = sprite;
  }

  /** Take `row`'s lift, shade and tint into row `slot`; its look and node stay. */
  rewrite(slot: number, row: DecorRow): void {
    this.write(slot, row);
  }

  lookOf(slot: number): DecorLook {
    const look = this.looks[this.look[slot] ?? 0];
    if (look === undefined) throw new Error(`decor slot ${slot} has no look`);
    return look;
  }

  x(slot: number): number {
    return halfCellToScreenX(this.hx[slot] ?? 0, this.hy[slot] ?? 0);
  }

  y(slot: number): number {
    return halfCellToScreenY(this.hy[slot] ?? 0);
  }

  /** The row `slot` holds now. */
  rowAt(slot: number): DecorRow {
    const brightness = this.brightness[slot] ?? Number.NaN;
    const tint = this.tint[slot] ?? NO_TINT;
    return {
      look: this.lookOf(slot),
      hx: this.hx[slot] ?? 0,
      hy: this.hy[slot] ?? 0,
      phase: this.phase[slot] ?? 0,
      lift: this.lift[slot] ?? 0,
      brightness: Number.isNaN(brightness) ? undefined : brightness,
      tint: tint === NO_TINT ? undefined : tint,
    };
  }

  /** How row `slot` stands to `row`, a row of the same object on the same node: with the same lift,
   *  shade and tint it draws what `row` would, whatever look each holds; with others, `row` takes its
   *  place by a move only where it has the same look. */
  compare(slot: number, row: DecorRow): RowLikeness {
    const brightness = this.brightness[slot] ?? Number.NaN;
    const same =
      this.lift[slot] === row.lift &&
      (row.brightness === undefined
        ? Number.isNaN(brightness)
        : brightness === Math.fround(row.brightness)) &&
      this.tint[slot] === (row.tint ?? NO_TINT);
    if (same) return 'same';
    return this.lookOf(slot) === row.look ? 'moved' : 'other';
  }

  /** The sprite row `slot` draws as now, made afresh. */
  rowSprite(slot: number): MapObjectSprite {
    const brightness = this.brightness[slot] ?? Number.NaN;
    const tint = this.tint[slot] ?? NO_TINT;
    return spriteOf(
      this.lookOf(slot),
      this.hx[slot] ?? 0,
      this.hy[slot] ?? 0,
      this.phase[slot] ?? 0,
      this.lift[slot] ?? 0,
      Number.isNaN(brightness) ? undefined : brightness,
      tint === NO_TINT ? undefined : tint,
    );
  }

  append(list: SlotList, slot: number): void {
    this.prev[slot] = list.tail;
    this.next[slot] = NO_SLOT;
    if (list.tail === NO_SLOT) list.head = slot;
    else this.next[list.tail] = slot;
    list.tail = slot;
    list.count++;
  }

  unlink(list: SlotList, slot: number): void {
    const before = this.prev[slot] ?? NO_SLOT;
    const after = this.next[slot] ?? NO_SLOT;
    if (before === NO_SLOT) list.head = after;
    else this.next[before] = after;
    if (after === NO_SLOT) list.tail = before;
    else this.prev[after] = before;
    list.count--;
  }

  /** The slots of `list` in order. */
  slotsOf(list: SlotList): number[] {
    const slots: number[] = [];
    for (let slot = list.head; slot !== NO_SLOT; slot = this.next[slot] ?? NO_SLOT) slots.push(slot);
    return slots;
  }

  clear(): void {
    this.capacity = 0;
    this.high = 0;
    this.freeHead = NO_SLOT;
    this.kind = new Uint8Array(0);
    this.hx = new Uint16Array(0);
    this.hy = new Uint16Array(0);
    this.phase = new Int32Array(0);
    this.tint = new Int32Array(0);
    this.look = new Uint16Array(0);
    this.prev = new Int32Array(0);
    this.next = new Int32Array(0);
    this.lift = new Float64Array(0);
    this.brightness = new Float32Array(0);
    this.sprites.length = 0;
    this.looks.length = 0;
    this.lookIds.clear();
  }

  private write(slot: number, row: DecorRow): void {
    this.hx[slot] = row.hx;
    this.hy[slot] = row.hy;
    this.phase[slot] = row.phase;
    this.lift[slot] = row.lift;
    this.brightness[slot] = row.brightness ?? Number.NaN;
    this.tint[slot] = row.tint ?? NO_TINT;
  }

  private take(kind: SlotKind): number {
    let slot = this.freeHead;
    if (slot === NO_SLOT) {
      if (this.high === this.capacity) this.grow();
      slot = this.high++;
      // Pushed, so the array stays packed as it grows rather than turning sparse.
      this.sprites.push(undefined);
    } else {
      this.freeHead = this.next[slot] ?? NO_SLOT;
    }
    this.kind[slot] = kind;
    return slot;
  }

  private grow(): void {
    const capacity = Math.max(INITIAL_CAPACITY, Math.ceil(this.capacity * GROWTH));
    const widen = <Column extends Uint8Array | Uint16Array | Int32Array | Float32Array | Float64Array>(
      column: Column,
      wider: Column,
    ): Column => {
      wider.set(column);
      return wider;
    };
    this.kind = widen(this.kind, new Uint8Array(capacity));
    this.hx = widen(this.hx, new Uint16Array(capacity));
    this.hy = widen(this.hy, new Uint16Array(capacity));
    this.phase = widen(this.phase, new Int32Array(capacity));
    this.tint = widen(this.tint, new Int32Array(capacity));
    this.look = widen(this.look, new Uint16Array(capacity));
    this.prev = widen(this.prev, new Int32Array(capacity));
    this.next = widen(this.next, new Int32Array(capacity));
    this.lift = widen(this.lift, new Float64Array(capacity));
    this.brightness = widen(this.brightness, new Float32Array(capacity));
    this.capacity = capacity;
  }
}
