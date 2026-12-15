import { Container, Rectangle, type Renderer, RenderTexture, Texture, type TextureSource } from 'pixi.js';
import { isVisible, TILE_HALF_W, type Viewport } from '../../data/projection/index.js';
import type { Camera } from '../../data/projection/iso.js';
import type { AtlasFrame } from '../../data/sprites/atlas.js';
import { TERRAIN_CHUNK_TILES } from '../terrain/index.js';
import { type GroundWave, groundWaveFrameIndex } from './ground-wave.js';
import { FLOATS_PER_RECT, GroundWaveLift, type ScreenRect } from './ground-wave-lift.js';
import { FLOATS_PER_CORNER, GroundWaveQuads } from './ground-wave-quads.js';

/** Waves are indexed in square blocks of the terrain chunk's horizontal pitch by their anchors, the
 *  point the cull tests, so a frame looks up only the blocks under the view. */
const BLOCK_PX = TERRAIN_CHUNK_TILES * TILE_HALF_W * 2;
/** Blocks on one row are this many keys apart, more than any map has columns. */
const BLOCK_ROW_STRIDE = 1 << 16;

const blockOf = (px: number): number => Math.floor(px / BLOCK_PX);
const blockKeyAt = (column: number, row: number): number => row * BLOCK_ROW_STRIDE + column;

/** The lift map grows in steps of this many pixels a side. */
const MAP_STEP_PX = 256;
/** Rows a block holds before its columns first grow. */
const BLOCK_ROWS = 16;

/** What waves of one kind draw: the displacement page and the loop of frames. */
export interface GroundWaveLook {
  readonly source: TextureSource;
  readonly frames: readonly AtlasFrame[];
}

/** Shore waves as rows of numbers, in placement order: wave `i` draws `looks[look[i]]` anchored at
 *  `(x[i], y[i])`, lifted `lift[i]`, from loop phase `phase[i]`, as a {@link GroundWave} of those
 *  fields would. */
export interface GroundWaveRows {
  readonly count: number;
  readonly x: ArrayLike<number>;
  readonly y: ArrayLike<number>;
  readonly lift: ArrayLike<number>;
  readonly phase: ArrayLike<number>;
  readonly look: ArrayLike<number>;
  readonly looks: readonly GroundWaveLook[];
}

/** The waves anchored in one block, in placement order, as columns. */
class WaveBlock {
  count = 0;
  /** Each wave's place in the layer's placement order. */
  seq = new Int32Array(BLOCK_ROWS);
  /** Anchors are lattice points, whole or half pixels, which single precision holds exactly. */
  x = new Float32Array(BLOCK_ROWS);
  y = new Float32Array(BLOCK_ROWS);
  lift = new Float64Array(BLOCK_ROWS);
  phase = new Int32Array(BLOCK_ROWS);
  /** The wave's loop among the layer's. */
  loop = new Int32Array(BLOCK_ROWS);

  /** Blocks draw in this order, so overlapping waves keep theirs: the place of the block's first wave
   *  when it was made, or when {@link GroundWaveLayer.change} last took waves out of it. */
  constructor(public order: number) {}

  push(seq: number, x: number, y: number, lift: number, phase: number, loop: number): void {
    if (this.count === this.seq.length) this.grow();
    const at = this.count++;
    this.seq[at] = seq;
    this.x[at] = x;
    this.y[at] = y;
    this.lift[at] = lift;
    this.phase[at] = phase;
    this.loop[at] = loop;
  }

  /** Take out the waves `drop` names, keeping the others' order; whether any went. */
  removeWhere(drop: (x: number, y: number) => boolean): boolean {
    let kept = 0;
    for (let at = 0; at < this.count; at++) {
      if (drop(this.x[at] ?? 0, this.y[at] ?? 0)) continue;
      if (kept !== at) {
        this.seq[kept] = this.seq[at] ?? 0;
        this.x[kept] = this.x[at] ?? 0;
        this.y[kept] = this.y[at] ?? 0;
        this.lift[kept] = this.lift[at] ?? 0;
        this.phase[kept] = this.phase[at] ?? 0;
        this.loop[kept] = this.loop[at] ?? 0;
      }
      kept++;
    }
    const removed = kept !== this.count;
    this.count = kept;
    return removed;
  }

  private grow(): void {
    const capacity = this.seq.length * 2;
    const widen = <Column extends Float32Array | Float64Array | Int32Array>(
      column: Column,
      wider: Column,
    ): Column => {
      wider.set(column);
      return wider;
    };
    this.seq = widen(this.seq, new Int32Array(capacity));
    this.x = widen(this.x, new Float32Array(capacity));
    this.y = widen(this.y, new Float32Array(capacity));
    this.lift = widen(this.lift, new Float64Array(capacity));
    this.phase = widen(this.phase, new Int32Array(capacity));
    this.loop = widen(this.loop, new Int32Array(capacity));
  }
}

const byPlacement = (a: WaveBlock, b: WaveBlock): number => a.order - b.order;

const within = (box: Viewport, x: number, y: number): boolean =>
  x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;

/** What the last lift map was drawn from; the same inputs draw the same map. */
interface LiftInputs {
  step: number;
  offsetX: number;
  offsetY: number;
  zoom: number;
  screenW: number;
  screenH: number;
  resolution: number;
  /** Bumped by every change of the waves. */
  revision: number;
}

/**
 * The shore waves. Original behavior: after the ground and the static landscape objects are drawn and
 * before creatures, each wave's current bob copies, for every written texel of value `v`, the pixel `v`
 * rows below it into its place, so the ground under the wave rises by 1 to 6 px while settlers stay put. Here the visible
 * waves render into a lift map over their screen rectangle, redrawn when the wave step, the camera, the screen
 * or the waves change, and a pass drawn after the ground chunks applies it under the wave quads. Approximations:
 * overlapping waves take the last drawn value instead of chaining their copies,
 * and static landscape objects, which the original lifts with the ground, stay put.
 */
export class GroundWaveLayer {
  /** The render root of the lift map, holding the wave quads. */
  private readonly root = new Container();
  private readonly quads = new GroundWaveQuads(Texture.EMPTY.source);
  /** The frames this redraw draws and each one's top-left corner in world px, in draw order. */
  private readonly drawnTextures: Texture[] = [];
  private drawnAt = new Float64Array(0);
  private readonly blocks = new Map<number, WaveBlock>();
  /** This frame's blocks in view, in placement order. */
  private readonly inView: WaveBlock[] = [];
  private revision = 0;
  /** The next wave's place in placement order. */
  private nextSeq = 0;
  /** Null until a map is drawn, and after a frame without one. */
  private drawnFrom: LiftInputs | null = null;
  private readonly textures = new Map<AtlasFrame, Texture>();
  /** The loop of each frame list the placed waves share, by its number among {@link loopTextures}. */
  private readonly loops = new Map<readonly AtlasFrame[], number>();
  /** Each loop's frames and their textures. */
  private readonly loopFrames: (readonly AtlasFrame[])[] = [];
  private readonly loopTextures: (readonly Texture[])[] = [];
  private map: RenderTexture | null = null;
  private readonly lift = new GroundWaveLift(Texture.EMPTY.source);
  /** The drawn waves' rectangles, `[x0, y0, x1, y1]` world px each, grown on demand. */
  private rects = new Float32Array(0);
  private readonly screenRect: ScreenRect = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  /** A restored GL context brings the lift map back blank, so the next frame draws it again. */
  private readonly onContextChange = {
    contextChange: (): void => {
      this.drawnFrom = null;
    },
  };

  constructor(
    private readonly renderer: Renderer,
    /** Drawn after the ground, outside its row-depth pass. */
    ground: Container,
  ) {
    this.root.addChild(this.quads.node);
    ground.addChild(this.lift.node);
    renderer.runners.contextChange.add(this.onContextChange);
  }

  /** Call once per map. */
  set(waves: readonly GroundWave[]): void {
    this.clear();
    for (const wave of waves) {
      if (wave.frames.length === 0) continue;
      this.push(wave.x, wave.y, wave.lift ?? 0, wave.phase, this.loopOf(wave));
    }
  }

  /** {@link set} for waves given as rows, the lists in order. */
  setRows(lists: readonly GroundWaveRows[]): void {
    this.clear();
    for (const rows of lists) this.pushRows(rows);
  }

  /** Take out the waves anchored inside `box` and place `added` after every wave placed before: the
   *  waves drawn as {@link setRows} of the waves left, then `added`, would draw them. */
  change(box: Viewport, added: GroundWaveRows): void {
    let changed = added.count > 0;
    this.forBlocksIn(box, (block, key) => {
      if (!block.removeWhere((x, y) => within(box, x, y))) return;
      changed = true;
      if (block.count === 0) this.blocks.delete(key);
      else block.order = block.seq[0] ?? 0;
    });
    this.pushRows(added);
    if (changed) this.revision++;
  }

  /** Lift the waves anchored inside `box` anew, each by `liftAt` its anchor, in its place. */
  relift(box: Viewport, liftAt: (x: number, y: number) => number): void {
    this.forBlocksIn(box, (block) => {
      for (let at = 0; at < block.count; at++) {
        const x = block.x[at] ?? 0;
        const y = block.y[at] ?? 0;
        if (!within(box, x, y)) continue;
        const lift = liftAt(x, y);
        if (lift === block.lift[at]) continue;
        block.lift[at] = lift;
        this.revision++;
      }
    });
  }

  /** Take one placed wave out (a script removed it); O(its block). An unknown wave is a no-op. */
  remove(wave: GroundWave): void {
    const block = this.blocks.get(blockKeyAt(blockOf(wave.x), blockOf(wave.y)));
    let gone = false;
    block?.removeWhere((x, y) => {
      if (gone || x !== wave.x || y !== wave.y) return false;
      gone = true;
      return true;
    });
    this.dropIfEmpty(wave.x, wave.y);
    this.revision++;
  }

  private clear(): void {
    this.blocks.clear();
    this.dropTextures();
    this.nextSeq = 0;
    this.revision++;
  }

  private pushRows(rows: GroundWaveRows): void {
    const loops = rows.looks.map((look) => this.loopOf(look));
    for (let i = 0; i < rows.count; i++) {
      const loop = loops[rows.look[i] ?? 0];
      if (loop === undefined || (this.loopFrames[loop]?.length ?? 0) === 0) continue;
      this.push(rows.x[i] ?? 0, rows.y[i] ?? 0, rows.lift[i] ?? 0, rows.phase[i] ?? 0, loop);
    }
  }

  private push(x: number, y: number, lift: number, phase: number, loop: number): void {
    const key = blockKeyAt(blockOf(x), blockOf(y));
    let block = this.blocks.get(key);
    if (block === undefined) {
      block = new WaveBlock(this.nextSeq);
      this.blocks.set(key, block);
    }
    block.push(this.nextSeq++, x, y, lift, phase, loop);
  }

  private dropIfEmpty(x: number, y: number): void {
    const key = blockKeyAt(blockOf(x), blockOf(y));
    if (this.blocks.get(key)?.count === 0) this.blocks.delete(key);
  }

  /** Call `visit` on each block whose square `box` meets. */
  private forBlocksIn(box: Viewport, visit: (block: WaveBlock, key: number) => void): void {
    for (let row = blockOf(box.minY); row <= blockOf(box.maxY); row++) {
      for (let column = blockOf(box.minX); column <= blockOf(box.maxX); column++) {
        const key = blockKeyAt(column, row);
        const block = this.blocks.get(key);
        if (block !== undefined) visit(block, key);
      }
    }
  }

  /**
   * Render this frame's lift map and switch the lift on, or off when no wave is on screen or `enabled`
   * is false. With any wave on screen the frame copies the ground under the waves and draws their
   * quads, plus a lift-map render whenever the wave step, the camera, the screen or the waves changed.
   * `resolution` is the texels per CSS pixel the world draws at, the renderer's unless it is upscaled.
   */
  update(
    vp: Viewport,
    camera: Camera,
    screenW: number,
    screenH: number,
    step: number,
    enabled: boolean,
    resolution: number = this.renderer.resolution,
  ): void {
    const zoom = camera.scale ?? 1;
    if (enabled && this.unchanged(step, camera, zoom, screenW, screenH, resolution)) return;
    let drawn = 0;
    // One target pixel round each quad covers whatever the lift map's own rasterisation of it touches.
    const pad = 1 / (zoom * resolution);
    // Written here rather than through a method: a call would box every coordinate it is handed.
    let rects = this.rects;
    let corners = this.drawnAt;
    if (enabled) {
      for (const block of this.blocksInView(vp)) {
        for (let w = 0; w < block.count; w++) {
          const anchorX = block.x[w] ?? 0;
          const anchorY = block.y[w] ?? 0;
          if (!isVisible(vp, anchorX, anchorY)) continue;
          const loop = block.loop[w] ?? 0;
          const frames = this.loopFrames[loop] ?? [];
          const index = groundWaveFrameIndex(block.phase[w] ?? 0, frames.length, step);
          const frame = frames[index];
          const texture = this.loopTextures[loop]?.[index];
          if (frame === undefined || texture === undefined || frame.width <= 0 || frame.height <= 0) continue;
          const x = anchorX + frame.offsetX;
          // The anchor and its cull stay pre-lift; the quad draws lifted.
          const y = anchorY - (block.lift[w] ?? 0) + frame.offsetY;
          if (rects.length < (drawn + 1) * FLOATS_PER_RECT) {
            this.growScratch(drawn + 1);
            rects = this.rects;
            corners = this.drawnAt;
          }
          this.drawnTextures[drawn] = texture;
          corners[drawn * FLOATS_PER_CORNER] = x;
          corners[drawn * FLOATS_PER_CORNER + 1] = y;
          const at = drawn * FLOATS_PER_RECT;
          rects[at] = x - pad;
          rects[at + 1] = y - pad;
          rects[at + 2] = x + frame.width + pad;
          rects[at + 3] = y + frame.height + pad;
          drawn++;
        }
      }
    }
    if (drawn === 0) {
      this.drawnFrom = null;
      this.setApplied(false);
      return;
    }
    // The map covers the quads' pixels on the screen and nothing else: drawn in screen pixels at a
    // whole-pixel offset, so each texel is the one a screen-sized map would hold there.
    const screen = this.screenOf(drawn, camera, zoom);
    const x0 = Math.max(0, Math.floor(screen.minX * resolution));
    const y0 = Math.max(0, Math.floor(screen.minY * resolution));
    const x1 = Math.min(Math.ceil(screenW * resolution), Math.ceil(screen.maxX * resolution));
    const y1 = Math.min(Math.ceil(screenH * resolution), Math.ceil(screen.maxY * resolution));
    if (x1 <= x0 || y1 <= y0) {
      this.drawnFrom = null;
      this.setApplied(false);
      return;
    }
    this.quads.set(
      drawn,
      this.drawnTextures,
      this.drawnAt,
      zoom * resolution,
      camera.offsetX * resolution - x0,
      camera.offsetY * resolution - y0,
    );
    const retired = this.map;
    const map = this.mapCovering(x1 - x0, y1 - y0);
    this.renderer.render({ container: this.root, target: map, clear: true });
    this.lift.set(map.source, x0, y0, resolution, zoom, this.rects, drawn, screen);
    // Only once the lift samples the new map: a bound texture destroyed under a shader is a Pixi warning.
    if (retired !== null && retired !== map) retired.destroy(true);
    this.setApplied(true);
    this.drawnFrom = {
      step,
      offsetX: camera.offsetX,
      offsetY: camera.offsetY,
      zoom,
      screenW,
      screenH,
      resolution,
      revision: this.revision,
    };
  }

  /** True when the lift map on the ground was drawn from these same inputs. */
  private unchanged(
    step: number,
    camera: Camera,
    zoom: number,
    screenW: number,
    screenH: number,
    resolution: number,
  ): boolean {
    const last = this.drawnFrom;
    return (
      last !== null &&
      last.step === step &&
      last.offsetX === camera.offsetX &&
      last.offsetY === camera.offsetY &&
      last.zoom === zoom &&
      last.screenW === screenW &&
      last.screenH === screenH &&
      last.resolution === resolution &&
      last.revision === this.revision
    );
  }

  /** The blocks whose square holds the view, in placement order. */
  private blocksInView(vp: Viewport): readonly WaveBlock[] {
    const inView = this.inView;
    inView.length = 0;
    if (this.blocks.size === 0) return inView;
    for (let row = blockOf(vp.minY); row <= blockOf(vp.maxY); row++) {
      for (let column = blockOf(vp.minX); column <= blockOf(vp.maxX); column++) {
        const block = this.blocks.get(blockKeyAt(column, row));
        if (block !== undefined) inView.push(block);
      }
    }
    return inView.sort(byPlacement);
  }

  /** The lift map is framed on the main camera, so another view of the world draws the ground unlifted. */
  suspend(suspended: boolean): void {
    this.lift.suspended = suspended;
  }

  destroy(): void {
    this.renderer.runners.contextChange.remove(this.onContextChange);
    this.drawnFrom = null;
    this.setApplied(false);
    this.blocks.clear();
    this.dropTextures();
    this.quads.destroy();
    this.root.destroy({ children: true });
    this.drawnTextures.length = 0;
    this.lift.destroy();
    this.map?.destroy(true);
    this.map = null;
  }

  private setApplied(applied: boolean): void {
    this.lift.active = applied;
  }

  /** Grow the rectangle and corner scratch to hold `count` quads, keeping what they hold. */
  private growScratch(count: number): void {
    const capacity = Math.max((this.rects.length / FLOATS_PER_RECT) * 2, count);
    const rects = new Float32Array(capacity * FLOATS_PER_RECT);
    rects.set(this.rects);
    this.rects = rects;
    const corners = new Float64Array(capacity * FLOATS_PER_CORNER);
    corners.set(this.drawnAt);
    this.drawnAt = corners;
  }

  /** The screen rectangle (CSS px) of the first `count` wave rectangles under `camera`. */
  private screenOf(count: number, camera: Camera, zoom: number): ScreenRect {
    const rect = this.screenRect;
    rect.minX = Number.POSITIVE_INFINITY;
    rect.minY = Number.POSITIVE_INFINITY;
    rect.maxX = Number.NEGATIVE_INFINITY;
    rect.maxY = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < count; i++) {
      rect.minX = Math.min(rect.minX, (this.rects[i * FLOATS_PER_RECT] ?? 0) * zoom + camera.offsetX);
      rect.minY = Math.min(rect.minY, (this.rects[i * FLOATS_PER_RECT + 1] ?? 0) * zoom + camera.offsetY);
      rect.maxX = Math.max(rect.maxX, (this.rects[i * FLOATS_PER_RECT + 2] ?? 0) * zoom + camera.offsetX);
      rect.maxY = Math.max(rect.maxY, (this.rects[i * FLOATS_PER_RECT + 3] ?? 0) * zoom + camera.offsetY);
    }
    return rect;
  }

  /** A lift map of at least `width` by `height` pixels, grown in steps so a pan does not reallocate it. */
  private mapCovering(width: number, height: number): RenderTexture {
    const map = this.map;
    if (map !== null && map.source.pixelWidth >= width && map.source.pixelHeight >= height) return map;
    const step = (px: number, have: number): number =>
      Math.max(have, Math.ceil(px / MAP_STEP_PX) * MAP_STEP_PX);
    const next = RenderTexture.create({
      width: step(width, map?.source.pixelWidth ?? 0),
      height: step(height, map?.source.pixelHeight ?? 0),
      resolution: 1,
      antialias: false,
    });
    next.source.scaleMode = 'nearest';
    this.map = next;
    return next;
  }

  /** The loop of `look`, its textures made once per frame list. */
  private loopOf(look: GroundWaveLook): number {
    // The frames hold values, not colours: a filtered sample would invent lifts between them.
    look.source.scaleMode = 'nearest';
    let loop = this.loops.get(look.frames);
    if (loop === undefined) {
      loop = this.loopTextures.length;
      this.loopFrames.push(look.frames);
      this.loopTextures.push(look.frames.map((frame) => this.textureFor(look.source, frame)));
      this.loops.set(look.frames, loop);
    }
    return loop;
  }

  private textureFor(source: TextureSource, frame: AtlasFrame): Texture {
    let texture = this.textures.get(frame);
    if (texture === undefined) {
      texture = new Texture({ source, frame: new Rectangle(frame.x, frame.y, frame.width, frame.height) });
      this.textures.set(frame, texture);
    }
    return texture;
  }

  private dropTextures(): void {
    for (const texture of this.textures.values()) texture.destroy(false);
    this.textures.clear();
    this.loops.clear();
    this.loopFrames.length = 0;
    this.loopTextures.length = 0;
  }
}
