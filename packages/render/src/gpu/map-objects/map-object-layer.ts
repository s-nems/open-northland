import { type BufferImageSource, Container, Mesh } from 'pixi.js';
import type { LightSiteList } from '../../data/lighting/light-sites.js';
import { aabbIntersects, TILE_HALF_W, type Viewport } from '../../data/projection/index.js';
import { FULL_DETAIL, type ViewDetail } from '../../data/view-detail.js';
import type { WindSway } from '../../data/weather/climate.js';
import { WEATHER_SECTOR_NODES } from '../../data/weather/field.js';
import { destroyMeshChildren } from '../mesh-teardown.js';
import { worldShadowStyle } from '../pixel-art/registry.js';
import type { GhostOccluder } from '../sprite-pool/occlusion.js';
import { TERRAIN_CHUNK_TILES } from '../terrain/index.js';
import type { TextureCache } from '../textures/texture-cache.js';
import { makeDecorCoverUniforms, makeGroundCoverTexture } from '../weather/ground-cover-shading.js';
import type { ShadowStyle } from '../world-batch/shadow-style.js';
import {
  animateDecorChunk,
  buildDecorChunk,
  type DecorBatchStyle,
  type DecorBounds,
  type DecorChunk,
  type DecorObjectQuads,
  emptyDecorBounds,
  fadeDecorChunk,
  includeDecorAt,
  includeDecorObject,
  litObject,
  moveDecorQuads,
  QuadUploads,
  retireDecorQuad,
} from './decor-batch.js';
import { DecorClipTable, makeDecorClipUniforms, writeDecorClipUniforms } from './decor-clip.js';
import { makeDecorShadowUniforms, writeDecorShadowStyle } from './decor-shadow-shader.js';
import {
  type DecorHandle,
  type DecorRow,
  DecorSlots,
  emptySlotList,
  isDecorRow,
  NO_SLOT,
  type RowLikeness,
  type SlotList,
} from './decor-slots.js';
import { type MapObjectSprite, type OneShotClip, oneShotEndTick } from './map-object-sprite.js';
import { ObjectLightIndex } from './object-lights.js';
import { TallObjectLayer } from './tall-blocks.js';

/**
 * Landscape objects share retained spatial blocks, split by whether they occlude a settler.
 */

/** Decor chunks partition world space into square blocks of this many px - the same horizontal pitch as
 *  a terrain chunk. */
const DECOR_CHUNK_PX = TERRAIN_CHUNK_TILES * TILE_HALF_W * 2;
/** A block's number is `row * BLOCK_ROW_STRIDE + column`; no map is this many blocks wide. */
const BLOCK_ROW_STRIDE = 1 << 16;

/** The frame inputs the whole layer's output is a function of: attach state and culling follow the
 *  viewport and fog, bound frames follow the tick and fog. */
interface UpdateInputs {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly tick: number;
  readonly motionTime: number;
  readonly wind: WindSway | undefined;
  readonly textureRevision: number;
  readonly fogEpoch: number | undefined;
  readonly collectOccluders: boolean;
}

/** When {@link MapObjectLayer.add} batches a decor block: at once, or once a cull shows it, so a load
 *  pays for the blocks on screen and the rest wait to be looked at. A block that has a chunk then waits
 *  for its turn among the blocks to batch again, at most {@link DECOR_REBATCH_OBJECTS} objects a frame. */
export type DecorBuild = 'now' | 'whenShown';

/** How many objects the chunks batched again in one frame hold at most, unless the first one holds
 *  more; an edit that adds to many blocks spreads over frames instead of stalling one. An editor design
 *  value, sized so a paste's grown blocks cost a bounded share of a frame. */
export const DECOR_REBATCH_OBJECTS = 2000;

/** A decor block waiting for a cull to show it: its slots in the order a chunk batches them, and the
 *  box they can draw in, the bounds its chunk will have or wider. */
interface PendingDecor extends DecorBounds, SlotList {}

/** The rows one {@link MapObjectLayer.change} takes out and draws anew. */
export interface DecorRowChange {
  readonly removed: readonly DecorHandle[];
  /** Each row drawn with its new lift, shade and tint; its look, node and phase stay. */
  readonly moved: ReadonlyMap<DecorHandle, DecorRow>;
}

const NO_ROW_CHANGE: DecorRowChange = { removed: [], moved: new Map() };
/** A row draws at its look's own size. */
const ROW_SCALE = 1;

/** The quads of a removed decor object, with the block and chunk they were batched in. */
interface RetiringQuads {
  readonly key: string;
  readonly chunk: DecorChunk;
  readonly quads: DecorObjectQuads;
}

/** A one-shot object still showing its clip, with the tick it ends on. */
interface PlayingClip {
  readonly obj: MapObjectSprite;
  readonly once: OneShotClip;
  readonly end: number;
}

export class MapObjectLayer {
  /** Flat map-object decor (waves, grass, mine stains). Its own Pixi render group, as the shadows are:
   *  a chunk shown or hidden, on a pan or for a portrait inset, rebuilds this short list of chunks. */
  readonly decorContainer = new Container({ isRenderGroup: true });
  /** The decor's cast shadows, mounted under {@link decorContainer}; its children pair with that
   *  container's by index. */
  readonly decorShadowContainer = new Container({ isRenderGroup: true });
  /** The chunk lanes {@link hideDecorOutside} hid. */
  private readonly hiddenDecor: Container[] = [];
  /** The chunks whose bodies it hid, which a fade change skips meanwhile. */
  private readonly hiddenDecorBodies: DecorChunk[] = [];
  private decorStyle: DecorBatchStyle = {
    shadow: makeDecorShadowUniforms(),
    cover: { texture: makeGroundCoverTexture(1, 1), uniforms: makeDecorCoverUniforms() },
    clips: { table: new DecorClipTable(), uniforms: makeDecorClipUniforms() },
    recolour: {
      lut: () => this.textures.recolourLutSource,
      rowOf: (source, frame) => this.textures.recolourRow(source, frame),
    },
  };
  /** The style the decor shadow uniforms hold; it starts as the authored silhouette, which is `null`. */
  private writtenShadowStyle: ShadowStyle | null = null;
  private readonly decorChunks = new Map<string, DecorChunk>();
  /** The blocks added with {@link DecorBuild} `whenShown` that no cull has shown yet. */
  private readonly pendingDecor = new Map<string, PendingDecor>();
  /** The objects added with {@link DecorBuild} `whenShown` to a block that has a chunk, which batches them
   *  again when a cull shows them: the chunk draws without them until then. */
  private readonly growingDecor = new Map<string, PendingDecor>();
  /** Each decor block's place in paint order, given as the block first comes: the chunks stand in
   *  {@link decorContainer} in this order whenever each is built, as an eager load would lay them. */
  private readonly decorOrder = new Map<string, number>();
  /** The viewport every waiting block it meets was batched for, until a block waits anew or grows:
   *  a frame over the same view has nothing to batch. */
  private batchedFor: Viewport | null = null;
  private readonly orderOfChunk = new WeakMap<Container, number>();
  private nextDecorOrder = 0;
  /** Each decor block's key by its number, made once rather than once per object. */
  private readonly blockKeys = new Map<number, string>();
  private readonly objects = new Set<MapObjectSprite>();
  /** The decor rows, and the slots of the waiting decor in each block's paint order. */
  private readonly slots = new DecorSlots();
  /** The slot of each sprite waiting in a block's list. */
  private readonly waitingSprites = new Map<MapObjectSprite, number>();
  private readonly tall: TallObjectLayer;
  private decorFade: number | undefined;
  /** The last frame's inputs; an identical frame skips the walk since the retained scene already
   *  matches. `remove` needs no reset - it detaches and zeroes directly. */
  private lastInputs: UpdateInputs | null = null;
  private environmentMotion = false;
  private detail: ViewDetail = FULL_DETAIL;
  /** The one-shot clips still playing: the work a frame's clip check walks, and only on a tick one ends. */
  private readonly playing: PlayingClip[] = [];
  private nextClipEnd = Number.POSITIVE_INFINITY;
  /** A finished clip's object to the still that replaced it, so removing the object the caller holds
   *  (a handover, a cleared footprint) removes what stands in its place now. */
  private readonly restOf = new Map<MapObjectSprite, MapObjectSprite>();
  private readonly lights = new ObjectLightIndex(DECOR_CHUNK_PX);

  constructor(
    spriteLayer: Container,
    private readonly textures: TextureCache,
  ) {
    this.tall = new TallObjectLayer(spriteLayer, textures);
  }

  setEnvironmentMotion(enabled: boolean): void {
    if (this.environmentMotion === enabled) return;
    this.environmentMotion = enabled;
    this.lastInputs = null;
  }

  /** What the view's scale leaves to draw: a tier stills the sway and takes the cast shadows off. */
  setDetail(detail: ViewDetail): void {
    if (this.detail === detail) return;
    this.detail = detail;
    this.lastInputs = null;
  }

  /**
   * The weather cover the decor dusts itself with, the same grid the terrain takes
   * (`TerrainLayer.setWeatherCover`); `null` draws the decor as without weather.
   */
  setWeatherCover(texels: Uint8Array | null, sectorsX: number, sectorsY: number): void {
    const group = this.decorStyle.cover.uniforms;
    if (texels === null || texels.length !== sectorsX * sectorsY * 4) {
      if (group.uniforms.uCover !== 0) {
        group.uniforms.uCover = 0;
        group.update();
      }
      return;
    }
    let texture = this.decorStyle.cover.texture;
    if (texture.width !== sectorsX || texture.height !== sectorsY)
      texture = this.rebindCover(sectorsX, sectorsY);
    (texture.resource as Uint8Array).set(texels);
    texture.update();
    group.uniforms.uCoverNodeScale.set([
      1 / (sectorsX * WEATHER_SECTOR_NODES),
      1 / (sectorsY * WEATHER_SECTOR_NODES),
    ]);
    group.uniforms.uCover = 1;
    group.update();
  }

  /** Append the burning objects within reach of `vp` to `out`, those on explored ground when `explored`
   *  gates it. */
  collectLights(
    vp: Viewport,
    out: LightSiteList,
    explored?: (tileX: number, tileY: number) => boolean,
  ): void {
    this.lights.collect(vp, out, explored);
  }

  /** Call once per map. */
  set(objects: readonly MapObjectSprite[]): void {
    this.destroy();
    this.add(objects);
  }

  /** Add script placements and decor rows, rebuilding only affected decor blocks. Existing object
   *  references are ignored. `build` says when a decor block without a chunk is batched; one that waits
   *  for a cull takes later additions too, whatever they ask. Returns the handles of the rows of
   *  `entries`, in order. */
  add(entries: readonly (MapObjectSprite | DecorRow)[], build: DecorBuild = 'now'): DecorHandle[] {
    const handles: DecorHandle[] = [];
    const byBlock = new Map<string, MapObjectSprite[]>();
    const tallByBlock = new Map<string, MapObjectSprite[]>();
    for (const entry of entries) {
      if (isDecorRow(entry)) {
        handles.push(this.addRow(entry, build, byBlock));
        continue;
      }
      const obj = entry;
      if (obj.frames.length === 0 || this.objects.has(obj)) continue;
      this.objects.add(obj);
      this.lights.add(obj);
      if (obj.once !== undefined) {
        const end = oneShotEndTick(obj.once, obj.frames.length);
        this.playing.push({ obj, once: obj.once, end });
        this.nextClipEnd = Math.min(this.nextClipEnd, end);
      }
      const key = this.blockKeyAt(obj.x, obj.y);
      if (obj.decor && this.holdDecor(key, obj, build, byBlock)) continue;
      this.bucket(obj.decor ? byBlock : tallByBlock, key, obj);
    }
    for (const [key, block] of byBlock) {
      const previous = this.decorChunks.get(key);
      if (previous === undefined) this.decorOrder.set(key, this.nextDecorOrder++);
      this.mountDecorChunk(key, buildDecorChunk(block, this.decorStyle), previous);
    }
    this.tall.build(tallByBlock);
    this.lastInputs = null;
    return handles;
  }

  /** Put `obj` in block `key`'s list of `buckets`, a decor block's starting with what its chunk holds. */
  private bucket(buckets: Map<string, MapObjectSprite[]>, key: string, obj: MapObjectSprite): void {
    let block = buckets.get(key);
    if (block === undefined) {
      block = obj.decor ? [...(this.decorChunks.get(key)?.quads.keys() ?? [])] : [];
      buckets.set(key, block);
    }
    block.push(obj);
  }

  /** Place `row` in a slot: waiting in its block's list, or batched in this add as its sprite. */
  private addRow(row: DecorRow, build: DecorBuild, batching: Map<string, MapObjectSprite[]>): DecorHandle {
    if (row.look.frames.length === 0) return NO_SLOT;
    const slot = this.slots.addRow(row);
    const x = this.slots.x(slot);
    const y = this.slots.y(slot);
    const key = this.blockKeyAt(x, y);
    const waiting = this.waitingListFor(key, build, batching);
    if (waiting === undefined) {
      this.bucket(batching, key, this.batchRow(slot));
      return slot;
    }
    this.slots.append(waiting, slot);
    includeDecorAt(waiting, x, y, row.look.frames, row.look.shadow?.frames, ROW_SCALE);
    return slot;
  }

  /** The sprite row `slot` batches as, which the layer draws from now on. */
  private batchRow(slot: number): MapObjectSprite {
    const obj = this.slots.rowSprite(slot);
    this.slots.setSprite(slot, obj);
    this.objects.add(obj);
    return obj;
  }

  /** The key of the decor block a drawn decor object stands in; undefined for a tall one. */
  private decorKeyOf(obj: MapObjectSprite): string | undefined {
    return obj.decor ? this.blockKeyAt(obj.x, obj.y) : undefined;
  }

  /** The key of the decor block holding world point `(x, y)`. */
  private blockKeyAt(x: number, y: number): string {
    const column = Math.floor(x / DECOR_CHUNK_PX);
    const row = Math.floor(y / DECOR_CHUNK_PX);
    const number = row * BLOCK_ROW_STRIDE + column;
    let key = this.blockKeys.get(number);
    if (key === undefined) {
      key = `${column},${row}`;
      this.blockKeys.set(number, key);
    }
    return key;
  }

  /** Keep decor `obj` of block `key` back from batching: in the block's waiting list, or in a new one
   *  when `build` asks to wait and the block is not batching in this add. */
  private holdDecor(
    key: string,
    obj: MapObjectSprite,
    build: DecorBuild,
    batching: ReadonlyMap<string, readonly MapObjectSprite[]>,
  ): boolean {
    const waiting = this.waitingListFor(key, build, batching);
    if (waiting === undefined) return false;
    const slot = this.slots.addSprite(obj);
    this.slots.append(waiting, slot);
    this.waitingSprites.set(obj, slot);
    includeDecorObject(waiting, obj);
    return true;
  }

  /** The waiting list block `key`'s next decor joins: its own, or a new one when `build` asks to wait
   *  and the block is not batching in this add; undefined when the decor batches now. */
  private waitingListFor(
    key: string,
    build: DecorBuild,
    batching: ReadonlyMap<string, readonly MapObjectSprite[]>,
  ): PendingDecor | undefined {
    const built = this.decorChunks.has(key);
    const waiting = built ? this.growingDecor : this.pendingDecor;
    let pending = waiting.get(key);
    if (pending === undefined) {
      if (build === 'now' || batching.has(key)) return undefined;
      pending = { ...emptyDecorBounds(), ...emptySlotList() };
      waiting.set(key, pending);
      if (!built) this.decorOrder.set(key, this.nextDecorOrder++);
    }
    this.batchedFor = null;
    return pending;
  }

  /** Take waiting `slot` out of block `key`'s list and free it; a list left empty goes. */
  private leaveWaiting(key: string, slot: number): void {
    const pending = this.pendingDecor.get(key) ?? this.growingDecor.get(key);
    if (pending === undefined) return;
    this.slots.unlink(pending, slot);
    this.slots.free(slot);
    if (pending.count > 0) return;
    if (this.growingDecor.get(key) === pending) {
      this.growingDecor.delete(key);
      return;
    }
    this.pendingDecor.delete(key);
    this.decorOrder.delete(key);
  }

  /** The objects `pending`'s slots stand for, in order: its sprites, and its rows batched. */
  private takeWaiting(pending: PendingDecor): MapObjectSprite[] {
    const objects: MapObjectSprite[] = [];
    for (const slot of this.slots.slotsOf(pending)) {
      if (this.slots.isRow(slot)) {
        objects.push(this.batchRow(slot));
        continue;
      }
      const obj = this.slots.spriteOf(slot);
      this.slots.free(slot);
      if (obj === undefined) continue;
      this.waitingSprites.delete(obj);
      objects.push(obj);
    }
    return objects;
  }

  /** Attach block `key`'s `chunk` in place of `previous`, which it destroys, or where the block's paint
   *  order puts it. */
  private mountDecorChunk(key: string, chunk: DecorChunk, previous: DecorChunk | undefined): void {
    const order = this.decorOrder.get(key) ?? this.nextDecorOrder++;
    const index =
      previous === undefined
        ? this.decorIndexOf(order)
        : this.decorContainer.getChildIndex(previous.container);
    if (previous !== undefined) destroyDecorChunk(previous);
    fadeDecorChunk(chunk, this.decorFade);
    this.orderOfChunk.set(chunk.container, order);
    this.decorContainer.addChildAt(chunk.container, index);
    this.decorShadowContainer.addChildAt(chunk.shadowContainer, index);
    this.decorChunks.set(key, chunk);
  }

  /** The child index of {@link decorContainer} a chunk of paint order `order` goes in. */
  private decorIndexOf(order: number): number {
    const chunks = this.decorContainer.children;
    let low = 0;
    let high = chunks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const at = chunks[middle];
      if (at !== undefined && (this.orderOfChunk.get(at) ?? 0) < order) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** Batch the waiting decor blocks `vp` meets, those without a chunk all, those with one up to the
   *  frame's share; whether a block `vp` meets still waits. */
  private buildShownDecor(vp: Viewport): boolean {
    const last = this.batchedFor;
    if (
      last !== null &&
      last.minX === vp.minX &&
      last.minY === vp.minY &&
      last.maxX === vp.maxX &&
      last.maxY === vp.maxY
    )
      return false;
    this.batchedFor = null;
    // `forEach`, not an entries loop: that allocates a pair per waiting block, most of a large map.
    this.pendingDecor.forEach((pending, key) => {
      if (!aabbIntersects(vp, pending)) return;
      this.pendingDecor.delete(key);
      this.mountDecorChunk(key, buildDecorChunk(this.takeWaiting(pending), this.decorStyle), undefined);
    });
    let batched = 0;
    for (const [key, growing] of this.growingDecor) {
      if (!aabbIntersects(vp, growing)) continue;
      const previous = this.decorChunks.get(key);
      if (previous === undefined) continue;
      if (batched > 0 && batched + previous.quads.size + growing.count > DECOR_REBATCH_OBJECTS) return true;
      this.growingDecor.delete(key);
      const objects = [...previous.quads.keys(), ...this.takeWaiting(growing)];
      batched += objects.length;
      this.mountDecorChunk(key, buildDecorChunk(objects, this.decorStyle), previous);
    }
    this.batchedFor = { minX: vp.minX, minY: vp.minY, maxX: vp.maxX, maxY: vp.maxY };
    return false;
  }

  /**
   * Take one placed object out of the built layers: a finished one-shot clip takes its resting still
   * with it, a playing one stops. A decor object's quad is zeroed in place rather than rebuilding the
   * batch: O(block members), and only on that first-touch event, never per frame. An unknown object is
   * a no-op.
   */
  remove(obj: MapObjectSprite): void {
    this.removeInto(obj, null);
  }

  /**
   * One change of many objects: each of `removed` and of `rows.removed` taken out as {@link remove}
   * takes it, then `moves` drawn as {@link move} draws them and `rows.moved` with their new numbers, then
   * `added` put in as {@link add} puts them, with `build`. A removed decor quad whose block this change
   * batches anew goes with its old chunk instead of being zeroed, and the others are zeroed in one
   * upload per buffer. Returns the handles of the rows of `added`, in order.
   */
  change(
    removed: readonly MapObjectSprite[],
    moves: ReadonlyMap<MapObjectSprite, MapObjectSprite>,
    added: readonly (MapObjectSprite | DecorRow)[],
    build: DecorBuild = 'now',
    rows: DecorRowChange = NO_ROW_CHANGE,
  ): DecorHandle[] {
    const retiring: RetiringQuads[] = [];
    for (const obj of removed) this.removeInto(obj, retiring);
    for (const handle of rows.removed) this.removeRowInto(handle, retiring);
    if (moves.size > 0) this.move(moves);
    if (rows.moved.size > 0) this.moveRows(rows.moved);
    const handles = added.length > 0 ? this.add(added, build) : [];
    const uploads = new QuadUploads();
    for (const { key, chunk, quads } of retiring) {
      // A chunk batched anew since holds none of the removed quads.
      if (this.decorChunks.get(key) !== chunk) continue;
      retireDecorQuad(quads.body, uploads);
      if (quads.shadow !== null) retireDecorQuad(quads.shadow, uploads);
    }
    uploads.flush();
    this.lastInputs = null;
    return handles;
  }

  /** The sprite row `handle` draws as: the one it batched as, or one made afresh while it waits. */
  rowSprite(handle: DecorHandle): MapObjectSprite {
    return this.slots.spriteOf(handle) ?? this.slots.rowSprite(handle);
  }

  /** The row `handle` holds now. */
  rowAt(handle: DecorHandle): DecorRow {
    return this.slots.rowAt(handle);
  }

  /** How row `handle` stands to `row`. */
  compareRow(handle: DecorHandle, row: DecorRow): RowLikeness {
    return this.slots.compare(handle, row);
  }

  /** Take row `handle` out: a batched one as {@link removeInto} takes its sprite, a waiting one from
   *  its block's list. */
  private removeRowInto(handle: DecorHandle, retiring: RetiringQuads[]): void {
    const obj = this.slots.spriteOf(handle);
    if (obj === undefined) {
      this.leaveWaiting(this.blockKeyAt(this.slots.x(handle), this.slots.y(handle)), handle);
      return;
    }
    this.removeInto(obj, retiring);
    this.slots.free(handle);
  }

  /** Draw each row of `moved` with its new numbers: a waiting one batches with them, a batched one is
   *  moved as {@link move} moves its sprite. */
  private moveRows(moved: ReadonlyMap<DecorHandle, DecorRow>): void {
    const batched = new Map<MapObjectSprite, MapObjectSprite>();
    for (const [handle, row] of moved) {
      this.slots.rewrite(handle, row);
      const from = this.slots.spriteOf(handle);
      if (from === undefined) continue;
      const to = this.slots.rowSprite(handle);
      this.slots.setSprite(handle, to);
      batched.set(from, to);
    }
    if (batched.size > 0) this.move(batched);
  }

  /** {@link remove}, the zeroing of a removed decor object's quads left to the caller in `retiring`
   *  where it is given. */
  private removeInto(obj: MapObjectSprite, retiring: RetiringQuads[] | null): void {
    const rest = this.restOf.get(obj);
    if (rest !== undefined) {
      this.restOf.delete(obj);
      this.removeInto(rest, retiring);
      return;
    }
    const playing = this.playing.findIndex((clip) => clip.obj === obj);
    // The cached earliest end may now name a removed clip; the next check just finds nothing due.
    if (playing >= 0) this.playing.splice(playing, 1);
    this.detach(obj, retiring);
  }

  /**
   * Draw each record of `moves` in the place of the record it is keyed by, after a terrain edit moved
   * the ground under it: the same object placed again, with a new lift and shade. A pair that batches
   * the same ({@link batchesAlike}) is redrawn where it lies, its quads rewritten or a tall one put in
   * its old place in its block, so the layer holds what a load of the new records builds. Any other
   * pair, or one keyed by a clip that gave way to its resting still, is removed and added; a key the
   * layer does not hold is skipped.
   */
  move(moves: ReadonlyMap<MapObjectSprite, MapObjectSprite>): void {
    const added: MapObjectSprite[] = [];
    const rekeyed = new Map<DecorChunk, Map<MapObjectSprite, MapObjectSprite>>();
    const uploads = new QuadUploads();
    for (const [from, to] of moves) {
      const drawn = this.objects.has(from);
      if (!drawn && !this.restOf.has(from)) continue;
      if (!drawn || !batchesAlike(from, to)) {
        this.remove(from);
        added.push(to);
        continue;
      }
      this.objects.delete(from);
      this.objects.add(to);
      this.lights.remove(from);
      this.lights.add(to);
      if (to.once !== undefined) {
        const clip = this.playing.findIndex((playing) => playing.obj === from);
        const playing = this.playing[clip];
        if (playing !== undefined) this.playing[clip] = { obj: to, once: to.once, end: playing.end };
      }
      if (this.tall.replace(from, to)) continue;
      const key = this.decorKeyOf(from);
      // A pair that batches alike draws in the same box, so the waiting block's bounds hold.
      const slot = this.waitingSprites.get(from);
      if (slot !== undefined) {
        this.waitingSprites.delete(from);
        this.waitingSprites.set(to, slot);
        this.slots.setSprite(slot, to);
        continue;
      }
      const chunk = key === undefined ? undefined : this.decorChunks.get(key);
      const quads = chunk?.quads.get(from);
      if (key === undefined || chunk === undefined || quads === undefined) continue;
      moveDecorQuads(quads, to, uploads);
      let renamed = rekeyed.get(chunk);
      if (renamed === undefined) {
        renamed = new Map();
        rekeyed.set(chunk, renamed);
      }
      renamed.set(from, to);
    }
    uploads.flush();
    // In the build's order, so a later rebuild of the chunk batches as a load would.
    for (const [chunk, renamed] of rekeyed) {
      const quads = new Map<MapObjectSprite, DecorObjectQuads>();
      chunk.quads.forEach((placed, obj) => {
        quads.set(renamed.get(obj) ?? obj, placed);
      });
      chunk.quads = quads;
    }
    if (added.length > 0) this.add(added);
    this.lastInputs = null;
  }

  /** Swap every one-shot clip that ended by `tick` for its resting still, or retire it. */
  private finishClips(tick: number): void {
    const rests: MapObjectSprite[] = [];
    let kept = 0;
    let next = Number.POSITIVE_INFINITY;
    for (const clip of this.playing) {
      if (clip.end > tick) {
        this.playing[kept++] = clip;
        next = Math.min(next, clip.end);
        continue;
      }
      this.detach(clip.obj);
      if (clip.once.rest !== null) {
        this.restOf.set(clip.obj, clip.once.rest);
        rests.push(clip.once.rest);
      }
    }
    this.playing.length = kept;
    this.nextClipEnd = next;
    if (rests.length > 0) this.add(rests);
  }

  /** {@link remove} without the one-shot bookkeeping. */
  private detach(obj: MapObjectSprite, retiring: RetiringQuads[] | null = null): void {
    if (!this.objects.delete(obj)) return;
    this.lights.remove(obj);
    if (this.tall.remove(obj)) return;
    const key = this.decorKeyOf(obj);
    if (key === undefined) return;
    const slot = this.waitingSprites.get(obj);
    if (slot !== undefined) {
      this.waitingSprites.delete(obj);
      this.leaveWaiting(key, slot);
      return;
    }
    const chunk = this.decorChunks.get(key);
    const quads = chunk?.quads.get(obj);
    if (chunk === undefined || quads === undefined) return;
    chunk.quads.delete(obj);
    if (chunk.quads.size === 0) {
      destroyDecorChunk(chunk);
      this.decorChunks.delete(key);
      const growing = this.growingDecor.get(key);
      if (growing === undefined) {
        this.decorOrder.delete(key);
        return;
      }
      // The block keeps its place in paint order and waits as one without a chunk.
      this.growingDecor.delete(key);
      this.pendingDecor.set(key, growing);
      this.batchedFor = null;
      return;
    }
    if (retiring !== null) {
      retiring.push({ key, chunk, quads });
      return;
    }
    retireDecorQuad(quads.body);
    if (quads.shadow !== null) retireDecorQuad(quads.shadow);
  }

  /**
   * Advance the landscape objects for one frame. Flat decor keeps drawing on ground the viewer does not
   * watch, because it reads as terrain dressing, but its animation freezes there. The weather's `wind`
   * bends the swaying vegetation only while environment motion is on; pass the same object while the
   * wind holds still. A one-shot clip that ended by `tick` gives way to its resting still first.
   */
  update(
    vp: Viewport,
    tick: number,
    fogStateOfCell?: (cellX: number, cellY: number) => number,
    fogEpoch?: number,
    timeTicks: number = tick,
    weatherWind?: WindSway,
    collectOccluders: boolean = false,
  ): void {
    if (tick >= this.nextClipEnd) this.finishClips(tick);
    // The GPU-played decor reads the clock and the fog switch of whichever view draws next.
    writeDecorClipUniforms(this.decorStyle.clips.uniforms, tick, fogStateOfCell !== undefined);
    const moves = this.environmentMotion && this.detail.motion;
    const motionTime = moves ? timeTicks : tick;
    const wind = moves ? weatherWind : undefined;
    const shadowStyle = worldShadowStyle();
    if (shadowStyle !== this.writtenShadowStyle) {
      writeDecorShadowStyle(this.decorStyle.shadow, shadowStyle);
      this.writtenShadowStyle = shadowStyle;
    }
    const textureRevision = this.textures.retryRevision;
    // A fog probe without an epoch has no change signal, so such a frame never counts as identical.
    const fogKeyed = fogStateOfCell === undefined || fogEpoch !== undefined;
    const last = this.lastInputs;
    if (
      fogKeyed &&
      last !== null &&
      last.minX === vp.minX &&
      last.minY === vp.minY &&
      last.maxX === vp.maxX &&
      last.maxY === vp.maxY &&
      last.tick === tick &&
      last.motionTime === motionTime &&
      last.wind === wind &&
      last.textureRevision === textureRevision &&
      last.fogEpoch === fogEpoch &&
      last.collectOccluders === collectOccluders &&
      !this.tall.holding
    ) {
      return;
    }
    this.lastInputs = fogKeyed
      ? {
          minX: vp.minX,
          minY: vp.minY,
          maxX: vp.maxX,
          maxY: vp.maxY,
          tick,
          motionTime,
          wind,
          textureRevision,
          fogEpoch,
          collectOccluders,
        }
      : null;
    const waitingShown =
      (this.pendingDecor.size > 0 || this.growingDecor.size > 0) && this.buildShownDecor(vp);
    // A frame like this one still has blocks to batch.
    if (waitingShown) this.lastInputs = null;
    for (const chunk of this.decorChunks.values()) {
      const visible = aabbIntersects(vp, chunk);
      chunk.container.visible = visible;
      chunk.shadowContainer.visible = visible && this.detail.landscapeShadows;
      if (!visible) continue;
      fadeDecorChunk(chunk, this.decorFade);
      animateDecorChunk(chunk, vp, tick, fogStateOfCell, fogEpoch);
    }
    this.tall.update(
      vp,
      tick,
      fogStateOfCell,
      motionTime,
      this.environmentMotion,
      wind,
      this.detail,
      collectOccluders,
      fogEpoch,
    );
  }

  /** See {@link TallObjectLayer.setHoldSlack}. */
  setHoldSlack(slack: number): void {
    this.tall.setHoldSlack(slack);
  }

  /** Hide the shown decor chunks, bodies and shadows, that `vp` misses, for a framed pass;
   *  {@link showDecor} shows them again. `vp` carries the margin {@link update}'s viewport does. */
  hideDecorOutside(vp: Viewport): void {
    for (const chunk of this.decorChunks.values()) {
      if (aabbIntersects(vp, chunk)) continue;
      if (chunk.container.visible) this.hiddenDecorBodies.push(chunk);
      for (const lane of [chunk.container, chunk.shadowContainer]) {
        if (!lane.visible) continue;
        lane.visible = false;
        this.hiddenDecor.push(lane);
      }
    }
  }

  /** Show the chunks {@link hideDecorOutside} hid, in the fade in force: a fade set while a chunk
   *  was hidden did not reach it. */
  showDecor(): void {
    for (const lane of this.hiddenDecor) lane.visible = true;
    this.hiddenDecor.length = 0;
    for (const chunk of this.hiddenDecorBodies) fadeDecorChunk(chunk, this.decorFade);
    this.hiddenDecorBodies.length = 0;
  }

  /** Fade the see-through decor to `alpha`, or draw it solid again on `undefined`. A change reaches the
   *  chunks on screen; a chunk built or scrolled in later takes the fade in force. */
  setDecorFade(alpha: number | undefined): void {
    if (alpha === this.decorFade) return;
    this.decorFade = alpha;
    for (const chunk of this.decorChunks.values()) {
      if (chunk.container.visible) fadeDecorChunk(chunk, alpha);
    }
  }

  /** The visible tall objects of the last {@link update} as the occlusion ghost scan's static
   *  occluder candidates, in the poses they bound this frame; empty before the first update. */
  get tallOccluders(): readonly GhostOccluder[] {
    return this.tall.occluders;
  }

  private rebindCover(sectorsX: number, sectorsY: number): BufferImageSource {
    const previous = this.decorStyle.cover.texture;
    const texture = makeGroundCoverTexture(sectorsX, sectorsY);
    this.decorStyle = { ...this.decorStyle, cover: { ...this.decorStyle.cover, texture } };
    for (const chunk of this.decorChunks.values()) {
      for (const child of chunk.container.children) {
        if (child instanceof Mesh && child.shader?.resources.uCoverTex !== undefined) {
          child.shader.resources.uCoverTex = texture;
        }
      }
    }
    previous.destroy();
    return texture;
  }

  /** Free the decor meshes + tall-object sprites (a map change re-invalidates both). */
  destroy(): void {
    for (const chunk of this.decorChunks.values()) destroyDecorChunk(chunk);
    this.decorChunks.clear();
    this.pendingDecor.clear();
    this.growingDecor.clear();
    this.batchedFor = null;
    this.decorOrder.clear();
    this.decorStyle.clips.table.clear();
    this.objects.clear();
    this.slots.clear();
    this.waitingSprites.clear();
    this.lights.clear();
    this.playing.length = 0;
    this.nextClipEnd = Number.POSITIVE_INFINITY;
    this.restOf.clear();
    this.tall.destroy();
    this.lastInputs = null;
  }

  /** {@link destroy} for good: also frees the weather cover texture and the clip table every map shares. */
  dispose(): void {
    this.destroy();
    this.decorStyle.cover.texture.destroy();
    this.decorStyle.clips.table.destroy();
  }
}

/** Whether `to` batches the same as `from`: the same feet, art, scale, phase, clip start and see-through
 *  view, and a shade or a tint only where `from` had one, so it can take `from`'s quads, batch slots and
 *  block. */
function batchesAlike(from: MapObjectSprite, to: MapObjectSprite): boolean {
  return (
    to.x === from.x &&
    to.y === from.y &&
    to.source === from.source &&
    to.frames === from.frames &&
    to.shadow === from.shadow &&
    to.scale === from.scale &&
    to.phase === from.phase &&
    to.decor === from.decor &&
    to.seeThrough === from.seeThrough &&
    to.once?.from === from.once?.from &&
    litObject(to) === litObject(from)
  );
}

function destroyDecorChunk(chunk: DecorChunk): void {
  for (const container of [chunk.container, chunk.shadowContainer]) {
    // A plain batch owns the texture view it draws through; the page source outlives it.
    for (const child of container.children) {
      if (child instanceof Mesh && child.shader === null) child.texture.destroy();
    }
    destroyMeshChildren(container);
    container.destroy({ children: true });
  }
}
