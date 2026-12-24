import { type BufferImageSource, Container } from 'pixi.js';
import type { LightSiteList } from '../../data/lighting/light-sites.js';
import { aabbIntersects, TILE_HALF_W, type Viewport } from '../../data/projection/index.js';
import { FULL_DETAIL, type ViewDetail } from '../../data/view-detail.js';
import type { WindSway } from '../../data/weather/climate.js';
import { WEATHER_SECTOR_NODES } from '../../data/weather/field.js';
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
  type DecorQuadDraw,
  DecorShaders,
  destroyDecorChunk,
  emptyDecorBounds,
  fadeDecorChunk,
  includeDecorAt,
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
  NO_QUAD,
  NO_SLOT,
  type RowLikeness,
  type SlotList,
} from './decor-slots.js';
import { type MapObjectSprite, type OneShotClip, oneShotEndTick } from './map-object-sprite.js';
import { type FlamePoint, ObjectLightIndex } from './object-lights.js';
import { ObjectOpenings } from './object-openings.js';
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
const DECOR_REBATCH_OBJECTS = 2000;

/** A decor block waiting for a cull to show it: its slots in the order a chunk batches them, and the
 *  box they can draw in, the bounds its chunk will have or wider. */
interface PendingDecor extends DecorBounds, SlotList {}

/** The rows one {@link MapObjectLayer.change} takes out and draws anew. */
export interface DecorRowChange {
  readonly removed: readonly DecorHandle[];
  /** Each row drawn with its new lift, shade and tint; its look, node and phase stay, and it is lit or
   *  not as before: a row {@link MapObjectLayer.compareRow} calls `'moved'`. */
  readonly moved: ReadonlyMap<DecorHandle, DecorRow>;
}

const NO_ROW_CHANGE: DecorRowChange = { removed: [], moved: new Map() };

/** The quads of a removed decor object, with the block and chunk they were batched in. */
interface RetiringQuads {
  readonly key: string;
  readonly chunk: DecorChunk;
  readonly body: number;
  readonly shadow: number;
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
    shaders: new DecorShaders(),
    quadDraw: 'instanced',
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
  /** Every decor object, row or sprite, as a slot in its block's list: waiting, or a chunk's members. */
  private readonly slots = new DecorSlots();
  /** The slot of each decor sprite. */
  private readonly spriteSlots = new Map<MapObjectSprite, number>();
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
  private readonly openings: ObjectOpenings;

  /** `quadDraw`: how the decor quads reach the GPU, one instance a quad unless a software renderer
   *  draws. */
  constructor(
    spriteLayer: Container,
    private readonly textures: TextureCache,
    quadDraw: DecorQuadDraw = 'instanced',
  ) {
    this.tall = new TallObjectLayer(spriteLayer, textures);
    this.openings = new ObjectOpenings(spriteLayer, this.tall);
    this.decorStyle = { ...this.decorStyle, quadDraw };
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

  /** Light this frame's night `level` (0 day, 1 full night) on the objects that shine within reach of `vp`,
   *  those on explored ground when `explored` gates it, and append their lights to `out`. Runs after
   *  {@link update}, whose sprites it marks. */
  lightNight(
    level: number,
    vp: Viewport,
    out: LightSiteList,
    explored?: (tileX: number, tileY: number) => boolean,
  ): void {
    this.openings.begin();
    if (level > 0) this.lights.collect(vp, level, out, this.openings, explored);
    this.openings.end();
  }

  /** Hide the lit openings from the views drawn by day, or show them again. */
  showOpenings(shown: boolean): void {
    this.openings.setVisible(shown);
  }

  /** Leave the torches at `points`, where the map's script may yet stand a flame, unlit until it does. */
  awaitFlames(points: readonly FlamePoint[]): void {
    this.lights.awaitFlames(points);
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
    const batching = new Map<string, SlotList>();
    const tallByBlock = new Map<string, MapObjectSprite[]>();
    for (const entry of entries) {
      if (isDecorRow(entry)) {
        if (entry.look.frames.length === 0) {
          handles.push(NO_SLOT);
          continue;
        }
        const slot = this.slots.addRow(entry);
        this.place(slot, build, batching);
        handles.push(slot);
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
      if (!obj.decor) {
        const key = this.blockKeyAt(obj.x, obj.y);
        let block = tallByBlock.get(key);
        if (block === undefined) {
          block = [];
          tallByBlock.set(key, block);
        }
        block.push(obj);
        continue;
      }
      const slot = this.slots.addSprite(obj);
      this.spriteSlots.set(obj, slot);
      this.place(slot, build, batching);
    }
    for (const [key, members] of batching) {
      const previous = this.decorChunks.get(key);
      if (previous === undefined) this.decorOrder.set(key, this.nextDecorOrder++);
      this.mountDecorChunk(key, buildDecorChunk(this.slots, members, this.decorStyle), previous);
    }
    this.tall.build(tallByBlock);
    this.lastInputs = null;
    return handles;
  }

  /** Put new decor `slot` in its block: waiting in the block's list, or in the list of the blocks
   *  `batching` in this add, which starts with what the block's chunk holds. */
  private place(slot: number, build: DecorBuild, batching: Map<string, SlotList>): void {
    const x = this.slots.x(slot);
    const y = this.slots.y(slot);
    const key = this.blockKeyAt(x, y);
    const waiting = this.waitingListFor(key, build, batching);
    if (waiting !== undefined) {
      this.slots.append(waiting, slot);
      includeDecorAt(
        waiting,
        x,
        y,
        this.slots.frames(slot),
        this.slots.shadow(slot)?.frames,
        this.slots.scale(slot),
      );
      return;
    }
    let members = batching.get(key);
    if (members === undefined) {
      members = emptySlotList();
      const chunk = this.decorChunks.get(key);
      if (chunk !== undefined) this.slots.splice(members, chunk.members);
      batching.set(key, members);
    }
    this.slots.append(members, slot);
  }

  /** The key of the decor block slot `slot` stands in. */
  private blockKeyOf(slot: number): string {
    return this.blockKeyAt(this.slots.x(slot), this.slots.y(slot));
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

  /** The waiting list block `key`'s next decor joins: its own, or a new one when `build` asks to wait
   *  and the block is not batching in this add; undefined when the decor batches now. */
  private waitingListFor(
    key: string,
    build: DecorBuild,
    batching: ReadonlyMap<string, SlotList>,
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
      const members = emptySlotList();
      this.slots.splice(members, pending);
      this.mountDecorChunk(key, buildDecorChunk(this.slots, members, this.decorStyle), undefined);
    });
    let batched = 0;
    for (const [key, growing] of this.growingDecor) {
      if (!aabbIntersects(vp, growing)) continue;
      const previous = this.decorChunks.get(key);
      if (previous === undefined) continue;
      const count = previous.members.count + growing.count;
      if (batched > 0 && batched + count > DECOR_REBATCH_OBJECTS) return true;
      this.growingDecor.delete(key);
      const members = emptySlotList();
      this.slots.splice(members, previous.members);
      this.slots.splice(members, growing);
      batched += count;
      this.mountDecorChunk(key, buildDecorChunk(this.slots, members, this.decorStyle), previous);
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
    for (const handle of rows.removed) this.removeSlot(handle, retiring);
    if (moves.size > 0) this.move(moves);
    if (rows.moved.size > 0) this.moveRows(rows.moved);
    const handles = added.length > 0 ? this.add(added, build) : [];
    const uploads = new QuadUploads();
    for (const { key, chunk, body, shadow } of retiring) {
      // A chunk batched anew since holds none of the removed quads.
      if (this.decorChunks.get(key) !== chunk) continue;
      retireDecorQuad(chunk, body, uploads);
      if (shadow !== NO_QUAD) retireDecorQuad(chunk, shadow, uploads);
    }
    uploads.flush();
    this.lastInputs = null;
    return handles;
  }

  /** The sprite row `handle` draws as, made afresh. */
  rowSprite(handle: DecorHandle): MapObjectSprite {
    return this.slots.rowSprite(handle);
  }

  /** The row `handle` holds now. */
  rowAt(handle: DecorHandle): DecorRow {
    return this.slots.rowAt(handle);
  }

  /** How row `handle` stands to `row`. */
  compareRow(handle: DecorHandle, row: DecorRow): RowLikeness {
    return this.slots.compare(handle, row);
  }

  /** Draw each row of `moved` with its new numbers: a waiting one batches with them, a batched one's
   *  quads are rewritten where they lie. */
  private moveRows(moved: ReadonlyMap<DecorHandle, DecorRow>): void {
    const uploads = new QuadUploads();
    for (const [handle, row] of moved) {
      this.slots.rewrite(handle, row);
      this.moveSlot(handle, uploads);
    }
    uploads.flush();
    this.lastInputs = null;
  }

  /** Rewrite batched `slot`'s quads for what it holds now; a waiting one batches with it later. */
  private moveSlot(slot: number, uploads: QuadUploads): void {
    if (this.slots.waits(slot)) return;
    const chunk = this.decorChunks.get(this.blockKeyOf(slot));
    if (chunk !== undefined) moveDecorQuads(chunk, this.slots, slot, uploads);
  }

  /** Take decor `slot` out and free it: from its block's waiting list, or from its chunk, whose quads
   *  for it are zeroed now or, given `retiring`, by the caller. A chunk left empty goes. */
  private removeSlot(slot: number, retiring: RetiringQuads[] | null): void {
    const key = this.blockKeyOf(slot);
    const chunk = this.decorChunks.get(key);
    if (this.slots.waits(slot) || chunk === undefined) {
      this.leaveWaiting(key, slot);
      return;
    }
    const body = this.slots.bodyAt(slot);
    const shadow = this.slots.shadowAt(slot);
    this.slots.unlink(chunk.members, slot);
    this.slots.free(slot);
    if (chunk.members.count === 0) {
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
      retiring.push({ key, chunk, body, shadow });
      return;
    }
    retireDecorQuad(chunk, body);
    if (shadow !== NO_QUAD) retireDecorQuad(chunk, shadow);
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
      // A pair that batches alike draws in the same box, so a waiting block's bounds hold.
      const slot = this.spriteSlots.get(from);
      if (slot === undefined) continue;
      this.spriteSlots.delete(from);
      this.spriteSlots.set(to, slot);
      this.slots.setSprite(slot, to);
      this.moveSlot(slot, uploads);
    }
    uploads.flush();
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
    const slot = this.spriteSlots.get(obj);
    if (slot === undefined) return;
    this.spriteSlots.delete(obj);
    this.removeSlot(slot, retiring);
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
      animateDecorChunk(chunk, vp, fogStateOfCell, fogEpoch);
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
    this.decorStyle.shaders.rebindCover(texture);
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
    this.decorStyle.shaders.clear();
    this.objects.clear();
    this.slots.clear();
    this.spriteSlots.clear();
    this.lights.clear();
    this.openings.clear();
    this.playing.length = 0;
    this.nextClipEnd = Number.POSITIVE_INFINITY;
    this.restOf.clear();
    this.tall.destroy();
    this.lastInputs = null;
  }

  /** {@link destroy} for good: also frees the weather cover texture and the clip table every map shares. */
  dispose(): void {
    this.destroy();
    this.openings.destroy();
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
