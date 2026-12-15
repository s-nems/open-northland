import type { TextureSource } from 'pixi.js';
import { halfCellToScreenX, halfCellToScreenY } from '../../data/projection/index.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import type { DecorEntries } from './decor-batch.js';
import type { MapObjectSprite, OneShotClip } from './map-object-sprite.js';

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
  return spriteAt(row.look, row.hx, row.hy, row.phase, row.lift, row.brightness, row.tint);
}

/** The sprite of a row of `look` on node `(hx, hy)`. */
function spriteAt(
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
/** No quad: a slot waiting for its block to batch, or an object that casts no shadow. */
export const NO_QUAD = -1;
/** A row draws at its look's own size. */
const ROW_SCALE = 1;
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

/** A block's decor, waiting or batched: its slots in paint order, linked through {@link DecorSlots}. */
export interface SlotList {
  head: number;
  tail: number;
  count: number;
}

export const emptySlotList = (): SlotList => ({ head: NO_SLOT, tail: NO_SLOT, count: 0 });

/**
 * The layer's decor as columns, one slot per object: a {@link DecorRow}'s numbers, or a sprite. A slot
 * stands in one list, in paint order: its block's waiting list until the block batches, then its chunk's
 * members, and it keeps where the chunk drew its quads.
 */
export class DecorSlots implements DecorEntries {
  private capacity = 0;
  /** Slots ever handed out; a freed one joins the free list. */
  private high = 0;
  private freeHead = NO_SLOT;
  private kind = new Uint8Array(0);
  private hx = new Uint16Array(0);
  private hy = new Uint16Array(0);
  private phases = new Int32Array(0);
  private tints = new Int32Array(0);
  private look = new Uint16Array(0);
  private lifts = new Float64Array(0);
  /** Each row's brightness, NaN where it has none. Single precision, as the record that draws it is. */
  private shades = new Float32Array(0);
  private prev = new Int32Array(0);
  private nextSlot = new Int32Array(0);
  /** Where its chunk drew each batched slot's body and shadow quads; {@link NO_QUAD} while it waits. */
  private body = new Int32Array(0);
  private cast = new Int32Array(0);
  /** A sprite slot's sprite; undefined for a row. */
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

  /** A slot standing for `sprite`. */
  addSprite(sprite: MapObjectSprite): number {
    const slot = this.take(SPRITE);
    this.sprites[slot] = sprite;
    return slot;
  }

  free(slot: number): void {
    this.kind[slot] = FREE;
    this.sprites[slot] = undefined;
    this.nextSlot[slot] = this.freeHead;
    this.freeHead = slot;
  }

  /** The sprite sprite slot `slot` stands for; undefined for a row. */
  spriteOf(slot: number): MapObjectSprite | undefined {
    return this.sprites[slot];
  }

  /** Point sprite slot `slot` at `sprite`. */
  setSprite(slot: number, sprite: MapObjectSprite): void {
    this.sprites[slot] = sprite;
  }

  /** The slot after `slot` in its list, {@link NO_SLOT} at the end. */
  next(slot: number): number {
    return this.nextSlot[slot] ?? NO_SLOT;
  }

  bodyAt(slot: number): number {
    return this.body[slot] ?? NO_QUAD;
  }

  shadowAt(slot: number): number {
    return this.cast[slot] ?? NO_QUAD;
  }

  placed(slot: number, body: number, shadow: number): void {
    this.body[slot] = body;
    this.cast[slot] = shadow;
  }

  /** Whether `slot` waits for its block to batch rather than standing in a chunk. */
  waits(slot: number): boolean {
    return this.bodyAt(slot) === NO_QUAD;
  }

  source(slot: number): TextureSource {
    return this.sprites[slot]?.source ?? this.lookOf(slot).source;
  }

  frames(slot: number): readonly AtlasFrame[] {
    return this.sprites[slot]?.frames ?? this.lookOf(slot).frames;
  }

  shadow(slot: number): MapObjectSprite['shadow'] {
    const sprite = this.sprites[slot];
    return sprite === undefined ? this.lookOf(slot).shadow : sprite.shadow;
  }

  seeThrough(slot: number): boolean {
    const sprite = this.sprites[slot];
    return (sprite === undefined ? this.lookOf(slot).seeThrough : sprite.seeThrough) === true;
  }

  scale(slot: number): number {
    return this.sprites[slot]?.scale ?? ROW_SCALE;
  }

  phase(slot: number): number {
    return this.sprites[slot]?.phase ?? this.phases[slot] ?? 0;
  }

  once(slot: number): OneShotClip | undefined {
    return this.sprites[slot]?.once;
  }

  lift(slot: number): number {
    const sprite = this.sprites[slot];
    return sprite === undefined ? (this.lifts[slot] ?? 0) : (sprite.lift ?? 0);
  }

  brightness(slot: number): number | undefined {
    const sprite = this.sprites[slot];
    if (sprite !== undefined) return sprite.brightness;
    const brightness = this.shades[slot] ?? Number.NaN;
    return Number.isNaN(brightness) ? undefined : brightness;
  }

  tint(slot: number): number | undefined {
    const sprite = this.sprites[slot];
    if (sprite !== undefined) return sprite.tint;
    const tint = this.tints[slot] ?? NO_TINT;
    return tint === NO_TINT ? undefined : tint;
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
    return this.sprites[slot]?.x ?? halfCellToScreenX(this.hx[slot] ?? 0, this.hy[slot] ?? 0);
  }

  y(slot: number): number {
    return this.sprites[slot]?.y ?? halfCellToScreenY(this.hy[slot] ?? 0);
  }

  /** The row `slot` holds now. */
  rowAt(slot: number): DecorRow {
    return {
      look: this.lookOf(slot),
      hx: this.hx[slot] ?? 0,
      hy: this.hy[slot] ?? 0,
      phase: this.phases[slot] ?? 0,
      lift: this.lifts[slot] ?? 0,
      brightness: this.brightness(slot),
      tint: this.tint(slot),
    };
  }

  /** How row `slot` stands to `row`, a row of the same object on the same node: with the same lift,
   *  shade and tint it draws what `row` would, whatever look each holds; with others, `row` takes its
   *  place by a move only where it has the same look and is lit as the slot is, by a shade or a tint,
   *  since only a batch's build decides whether the batch is lit. */
  compare(slot: number, row: DecorRow): RowLikeness {
    const brightness = this.shades[slot] ?? Number.NaN;
    const tint = this.tints[slot] ?? NO_TINT;
    const same =
      this.lifts[slot] === row.lift &&
      (row.brightness === undefined
        ? Number.isNaN(brightness)
        : brightness === Math.fround(row.brightness)) &&
      tint === (row.tint ?? NO_TINT);
    if (same) return 'same';
    const lit = !Number.isNaN(brightness) || tint !== NO_TINT;
    const litRow = row.brightness !== undefined || row.tint !== undefined;
    return this.lookOf(slot) === row.look && lit === litRow ? 'moved' : 'other';
  }

  /** The sprite row `slot` draws as now, made afresh. */
  rowSprite(slot: number): MapObjectSprite {
    return spriteAt(
      this.lookOf(slot),
      this.hx[slot] ?? 0,
      this.hy[slot] ?? 0,
      this.phases[slot] ?? 0,
      this.lifts[slot] ?? 0,
      this.brightness(slot),
      this.tint(slot),
    );
  }

  append(list: SlotList, slot: number): void {
    this.prev[slot] = list.tail;
    this.nextSlot[slot] = NO_SLOT;
    if (list.tail === NO_SLOT) list.head = slot;
    else this.nextSlot[list.tail] = slot;
    list.tail = slot;
    list.count++;
  }

  unlink(list: SlotList, slot: number): void {
    const before = this.prev[slot] ?? NO_SLOT;
    const after = this.nextSlot[slot] ?? NO_SLOT;
    if (before === NO_SLOT) list.head = after;
    else this.nextSlot[before] = after;
    if (after === NO_SLOT) list.tail = before;
    else this.prev[after] = before;
    list.count--;
  }

  relink(list: SlotList, slots: readonly number[]): void {
    list.head = NO_SLOT;
    list.tail = NO_SLOT;
    list.count = 0;
    for (const slot of slots) this.append(list, slot);
  }

  /** Move every slot of `from` to the end of `to`, in order, leaving `from` empty. */
  splice(to: SlotList, from: SlotList): void {
    if (from.head === NO_SLOT) return;
    this.prev[from.head] = to.tail;
    if (to.tail === NO_SLOT) to.head = from.head;
    else this.nextSlot[to.tail] = from.head;
    to.tail = from.tail;
    to.count += from.count;
    from.head = NO_SLOT;
    from.tail = NO_SLOT;
    from.count = 0;
  }

  clear(): void {
    this.capacity = 0;
    this.high = 0;
    this.freeHead = NO_SLOT;
    this.kind = new Uint8Array(0);
    this.hx = new Uint16Array(0);
    this.hy = new Uint16Array(0);
    this.phases = new Int32Array(0);
    this.tints = new Int32Array(0);
    this.look = new Uint16Array(0);
    this.prev = new Int32Array(0);
    this.nextSlot = new Int32Array(0);
    this.lifts = new Float64Array(0);
    this.shades = new Float32Array(0);
    this.body = new Int32Array(0);
    this.cast = new Int32Array(0);
    this.sprites.length = 0;
    this.looks.length = 0;
    this.lookIds.clear();
  }

  private write(slot: number, row: DecorRow): void {
    this.hx[slot] = row.hx;
    this.hy[slot] = row.hy;
    this.phases[slot] = row.phase;
    this.lifts[slot] = row.lift;
    this.shades[slot] = row.brightness ?? Number.NaN;
    this.tints[slot] = row.tint ?? NO_TINT;
  }

  private take(kind: SlotKind): number {
    let slot = this.freeHead;
    if (slot === NO_SLOT) {
      if (this.high === this.capacity) this.grow();
      slot = this.high++;
      // Pushed, so the array stays packed as it grows rather than turning sparse.
      this.sprites.push(undefined);
    } else {
      this.freeHead = this.nextSlot[slot] ?? NO_SLOT;
    }
    this.kind[slot] = kind;
    this.body[slot] = NO_QUAD;
    this.cast[slot] = NO_QUAD;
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
    this.phases = widen(this.phases, new Int32Array(capacity));
    this.tints = widen(this.tints, new Int32Array(capacity));
    this.look = widen(this.look, new Uint16Array(capacity));
    this.prev = widen(this.prev, new Int32Array(capacity));
    this.nextSlot = widen(this.nextSlot, new Int32Array(capacity));
    this.lifts = widen(this.lifts, new Float64Array(capacity));
    this.shades = widen(this.shades, new Float32Array(capacity));
    this.body = widen(this.body, new Int32Array(capacity));
    this.cast = widen(this.cast, new Int32Array(capacity));
    this.capacity = capacity;
  }
}
