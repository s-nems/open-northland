import { NEUTRAL_TINT } from '@open-northland/data';
import { FOG_STATE } from '@open-northland/sim';
import { Buffer, BufferUsage, Container, Geometry, Mesh, type Shader, type TextureSource } from 'pixi.js';
import { aabbIntersects, screenToCell, TILE_HALF_W, type Viewport } from '../../data/projection/index.js';
import type { AtlasFrame } from '../../data/sprites/index.js';
import { PAGE_SAMPLER_SLOTS } from '../terrain/page-samplers.js';
import { type DecorCoverBinding, makeShadedDecorShader } from '../terrain/shading.js';
import { recolourOf } from '../textures/recoloured-pages.js';
import { SHADOW_BLUR_PADDING } from '../textures/soft-shadow-cache.js';
import { updateByteRange } from '../world-batch/attribute-buffer.js';
import {
  CLIP_COUNT,
  CLIP_ENTRY,
  CLIP_FLOATS,
  CLIP_SCALE,
  CLIP_START,
  type DecorClipBinding,
  HIDDEN_CLIP,
} from './decor-clip.js';
import { type DecorShadowUniforms, makeDecorShadowShader } from './decor-shadow-shader.js';
import { NO_QUAD, NO_SLOT, type SlotList } from './decor-slots.js';
import type { MapObjectSprite, OneShotClip } from './map-object-sprite.js';

/**
 * Flat ground decor batched into per-block meshes of quads, a block's pages sharing its draw calls. A
 * quad is one record: the feet it stands on, the clip it plays (`decor-clip.ts`) and, on the body lane,
 * its shade; the vertex shader places its corners ({@link DecorQuadDraw}). Translucency rides in the atlas texture's
 * own alpha channel; there is no per-object opacity, so the objects the see-through view fades batch into
 * meshes of their own, which fade whole. An object's cast shadow batches the same way from its silhouette
 * page, into a container the layer draws under every decor body, in quads the soft edge's reach wider
 * than their frames.
 */

/** Which of an object's two index-paired frame lists a batch draws. */
type DecorLane = 'body' | 'shadow';

/**
 * The decor a chunk batches, read slot by slot: each slot an object the layer holds, a row of numbers or
 * a sprite. A chunk's members are a list of slots, and the chunk tells each slot where it drew its quads.
 */
export interface DecorEntries {
  /** The slot after `slot` in its list, {@link NO_SLOT} at the end. */
  next(slot: number): number;
  source(slot: number): TextureSource;
  frames(slot: number): readonly AtlasFrame[];
  shadow(slot: number): MapObjectSprite['shadow'];
  seeThrough(slot: number): boolean;
  x(slot: number): number;
  y(slot: number): number;
  lift(slot: number): number;
  scale(slot: number): number;
  phase(slot: number): number;
  once(slot: number): OneShotClip | undefined;
  brightness(slot: number): number | undefined;
  tint(slot: number): number | undefined;
  /** Where its chunk drew `slot`'s body and shadow quads, as {@link quadAt} gives them. */
  bodyAt(slot: number): number;
  shadowAt(slot: number): number;
  placed(slot: number, body: number, shadow: number): void;
  /** Link `list` anew as `slots`, in their order. */
  relink(list: SlotList, slots: readonly number[]): void;
}

function laneSource(entries: DecorEntries, slot: number, lane: DecorLane): TextureSource | undefined {
  return lane === 'body' ? entries.source(slot) : entries.shadow(slot)?.source;
}

/** Source pixels a lane's quad extends past its frame on every side. */
function laneMargin(lane: DecorLane): number {
  return lane === 'shadow' ? SHADOW_BLUR_PADDING : 0;
}

const F32_BYTES = Float32Array.BYTES_PER_ELEMENT;
/** Where a quad record's fields sit, in floats: its feet `(x, y)`, lifted as it draws, then its clip. */
const ANCHOR_X = 0;
const ANCHOR_Y = 1;
const CLIP_AT = 2;
/** A body quad's shade after its clip, `aShade`: brightness, tint, LUT row and page. */
const SHADE_AT = CLIP_AT + CLIP_FLOATS;
const BRIGHTNESS_AT = SHADE_AT;
const TINT_AT = SHADE_AT + 1;
const LUT_ROW_AT = SHADE_AT + 2;
const SHADE_FLOATS = 4;

/** A lane's quad record: its floats and where its page sits. A shadow quad carries no shade. */
interface RecordLayout {
  readonly floats: number;
  readonly page: number;
}
const BODY_RECORD: RecordLayout = { floats: SHADE_AT + SHADE_FLOATS, page: SHADE_AT + SHADE_FLOATS - 1 };
const SHADOW_RECORD: RecordLayout = { floats: SHADE_AT + 1, page: SHADE_AT };

const layoutOf = (lane: DecorLane): RecordLayout => (lane === 'body' ? BODY_RECORD : SHADOW_RECORD);

/** The LUT row of a quad of a coloured page. */
const NO_LUT_ROW = -1;
/** The brightness of a quad of a batch with no shade or tint of its own, which draws its texel as a
 *  plain mesh would. */
const PLAIN_QUAD = -1;

/** The two triangles every quad draws, its corners as `decorClipVertex` numbers them. */
const QUAD_TRIANGLES = [0, 1, 2, 0, 2, 3] as const;
const QUAD_CORNERS = 4;

const QUAD_INDICES = new Buffer({
  data: Uint16Array.from(QUAD_TRIANGLES),
  usage: BufferUsage.INDEX | BufferUsage.COPY_DST,
});

/**
 * How a layer's decor quads reach the GPU: each quad one instance of a shared quad, or each quad's record
 * repeated on its four corners and drawn through an index, one draw a mesh. A software renderer such as
 * SwiftShader draws each instance as a draw of its own, so it takes the corners.
 */
export type DecorQuadDraw = 'instanced' | 'corners';

/** The quads of every `corners` mesh, numbered as their corners are: one index buffer, grown to the
 *  largest mesh built. */
let cornerIndices: Buffer | null = null;

function cornerIndicesFor(quads: number): Buffer {
  const held = cornerIndices === null ? 0 : cornerIndices.data.length / QUAD_TRIANGLES.length;
  if (cornerIndices !== null && held >= quads) return cornerIndices;
  const room = Math.min(QUAD_STRIDE, Math.max(quads, 2 * held));
  const data = new Uint32Array(room * QUAD_TRIANGLES.length);
  for (let quad = 0; quad < room; quad++)
    for (const [at, corner] of QUAD_TRIANGLES.entries())
      data[quad * QUAD_TRIANGLES.length + at] = quad * QUAD_CORNERS + corner;
  // One buffer for every mesh: a grown copy keeps the numbers a smaller mesh draws.
  if (cornerIndices === null)
    cornerIndices = new Buffer({ data, usage: BufferUsage.INDEX | BufferUsage.COPY_DST });
  else cornerIndices.data = data;
  return cornerIndices;
}

/** What every decor batch of a layer shares: its cast-shadow style, its weather cover, its clip table
 *  and clock, its recolouring, its shaders and how its quads reach the GPU. */
export interface DecorBatchStyle {
  readonly shadow: DecorShadowUniforms;
  readonly cover: DecorCoverBinding;
  readonly clips: DecorClipBinding;
  readonly recolour: DecorRecolour;
  readonly shaders: DecorShaders;
  readonly quadDraw: DecorQuadDraw;
}

/**
 * The shaders of a layer's decor meshes: one for each lane and run of pages, shared by every mesh that
 * draws those pages in that order. A shader per mesh would hold a bind group of its own, which listens
 * to every page, uniform group and table it binds, so each mesh would grow their listener lists by one.
 */
export class DecorShaders {
  private readonly byKey = new Map<string, Shader>();

  /** The shader of `lane` for meshes drawing `pages` with `style`. */
  shaderFor(lane: DecorLane, pages: readonly TextureSource[], style: DecorBatchStyle): Shader {
    let key: string = lane;
    for (const page of pages) key += `,${page.uid}`;
    let shader = this.byKey.get(key);
    if (shader === undefined) {
      shader =
        lane === 'shadow'
          ? makeDecorShadowShader(pages, style.shadow, style.clips)
          : makeShadedDecorShader(pages, style.cover, style.clips, style.recolour.lut());
      this.byKey.set(key, shader);
    }
    return shader;
  }

  /** Point every body shader at the weather cover `texture`. */
  rebindCover(texture: TextureSource): void {
    for (const shader of this.byKey.values())
      if (shader.resources.uCoverTex !== undefined) shader.resources.uCoverTex = texture;
  }

  /** Destroy every shader, for a new map: no mesh draws through them any more. */
  clear(): void {
    for (const shader of this.byKey.values()) shader.destroy();
    this.byKey.clear();
  }
}

/** How a recoloured stem's decor reads its colours: the LUT, and each frame's row of it
 *  ({@link NO_LUT_ROW} for a frame of a coloured page). */
export interface DecorRecolour {
  lut(): TextureSource;
  rowOf(source: TextureSource, frame: AtlasFrame): number;
}

/** The LUT row an object's body draws through, -1 for none; every frame of an object is one stem's. */
function bodyRow(entries: DecorEntries, slot: number, recolour: DecorRecolour): number {
  const frame = entries.frames(slot)[0];
  return frame === undefined ? NO_LUT_ROW : recolour.rowOf(entries.source(slot), frame);
}

/** Whether an object carries a brightness or a tint of its own, which only a lit batch draws. */
export const litObject = (obj: MapObjectSprite): boolean =>
  obj.brightness !== undefined || obj.tint !== undefined;

const litSlot = (entries: DecorEntries, slot: number): boolean =>
  entries.brightness(slot) !== undefined || entries.tint(slot) !== undefined;

/** The brightness a body quad of `slot` holds in a batch, plain or lit: a lit batch draws an object of
 *  no shade of its own at full light. */
const quadBrightness = (plain: boolean, entries: DecorEntries, slot: number): number =>
  plain ? PLAIN_QUAD : (entries.brightness(slot) ?? 1);

/** The objects of one page on one lane that draw together, still or animated. */
interface BatchSpec {
  readonly source: TextureSource;
  readonly slots: number[];
}

/** A chunk's quad numbers `mesh * QUAD_STRIDE + quad`: a chunk holds fewer objects than this. */
const QUAD_STRIDE = 0x10000;

/** The number of quad `quad` of the chunk's mesh `mesh`. */
const quadAt = (mesh: number, quad: number): number => mesh * QUAD_STRIDE + quad;

/** One mesh of a chunk: its quads' records, kept on the CPU for the moves, fog flags and re-uploads,
 *  and the GPU buffer they upload to: the records themselves, or with {@link DecorQuadDraw} `corners`
 *  each record four times in `corners`. */
export interface DecorMesh {
  readonly mesh: Mesh<Geometry, Shader>;
  readonly records: Float32Array;
  readonly corners: Float32Array | null;
  readonly buffer: Buffer;
  readonly layout: RecordLayout;
  /** The quads a fog flag change left ahead of the GPU copy, an empty range when none. */
  flaggedFrom: number;
  flaggedTo: number;
}

/** A chunk's meshes and animated quads as its lanes build them. */
interface ChunkBuild {
  readonly meshes: DecorMesh[];
  /** Each animated quad as its number ({@link quadAt}) and its object's slot. */
  readonly animated: number[];
  /** The slots in the order their bodies were drawn. */
  readonly drawn: number[];
}

/** The geometry of `quads` quads whose records `buffer` holds, one a quad or one a corner. */
function decorGeometry(buffer: Buffer, layout: RecordLayout, quads: number, draw: DecorQuadDraw): Geometry {
  const stride = layout.floats * F32_BYTES;
  const instance = draw === 'instanced';
  const field = (at: number, format: 'float32' | 'float32x2' | 'float32x4') =>
    ({ buffer, format, offset: at * F32_BYTES, stride, instance }) as const;
  const attributes =
    layout === BODY_RECORD
      ? {
          aAnchor: field(ANCHOR_X, 'float32x2'),
          aClip: field(CLIP_AT, 'float32x4'),
          aShade: field(SHADE_AT, 'float32x4'),
        }
      : {
          aAnchor: field(ANCHOR_X, 'float32x2'),
          aClip: field(CLIP_AT, 'float32x4'),
          aPage: field(layout.page, 'float32'),
        };
  return instance
    ? new Geometry({ attributes, indexBuffer: QUAD_INDICES, instanceCount: quads })
    : new Geometry({
        attributes,
        indexBuffer: cornerIndicesFor(quads),
        indexCount: quads * QUAD_TRIANGLES.length,
      });
}

/** Copy records `[first, end]` onto each of their quads' corners in `corners`. */
function copyCorners(
  records: Float32Array,
  corners: Float32Array,
  floats: number,
  first: number,
  end: number,
): void {
  for (let quad = first; quad <= end; quad++) {
    const record = records.subarray(quad * floats, (quad + 1) * floats);
    for (let corner = 0; corner < QUAD_CORNERS; corner++)
      corners.set(record, (quad * QUAD_CORNERS + corner) * floats);
  }
}

/** Write the feet of `slot`'s object into record `quad`: where it stands, lifted as it draws. */
function writeAnchor(
  records: Float32Array,
  layout: RecordLayout,
  quad: number,
  entries: DecorEntries,
  slot: number,
): void {
  const r = quad * layout.floats;
  records[r + ANCHOR_X] = entries.x(slot);
  records[r + ANCHOR_Y] = entries.y(slot) - entries.lift(slot);
}

/**
 * Batch `run`, consecutive lane batches in paint order, into one mesh whose quads keep the batches'
 * order, the paint order separate meshes had. Each quad names its page among `pages` and plays its
 * clip; a batch with no lit object draws its quads as a plain mesh would ({@link PLAIN_QUAD}).
 */
function buildRun(
  entries: DecorEntries,
  run: readonly BatchSpec[],
  pages: readonly TextureSource[],
  lane: DecorLane,
  style: DecorBatchStyle,
  container: Container,
  chunk: ChunkBuild,
): void {
  const layout = layoutOf(lane);
  let quads = 0;
  for (const spec of run) quads += spec.slots.length;
  if (quads > QUAD_STRIDE) throw new Error(`a decor chunk of ${quads} objects`);
  const records = new Float32Array(quads * layout.floats);
  const meshIndex = chunk.meshes.length;
  const margin = laneMargin(lane);
  const { table } = style.clips;
  let quad = 0;
  for (const spec of run) {
    const page = pages.indexOf(spec.source);
    // A batch with no lit object draws its texels as a plain mesh would.
    const plain = !spec.slots.some((slot) => litSlot(entries, slot));
    for (const slot of spec.slots) {
      const count = entries.frames(slot).length;
      const frames = lane === 'body' ? entries.frames(slot) : (entries.shadow(slot)?.frames ?? []);
      const once = entries.once(slot);
      const r = quad * layout.floats;
      writeAnchor(records, layout, quad, entries, slot);
      records[r + CLIP_AT + CLIP_ENTRY] = table.entryOf({ frames, page: spec.source, margin }, count);
      records[r + CLIP_AT + CLIP_COUNT] = once === undefined ? count : -count;
      records[r + CLIP_AT + CLIP_START] = once === undefined ? entries.phase(slot) : once.from;
      // Watched until a fog answer says otherwise.
      records[r + CLIP_AT + CLIP_SCALE] = entries.scale(slot);
      records[r + layout.page] = page;
      const at = quadAt(meshIndex, quad);
      if (lane === 'body') {
        records[r + BRIGHTNESS_AT] = quadBrightness(plain, entries, slot);
        records[r + TINT_AT] = entries.tint(slot) ?? NEUTRAL_TINT;
        records[r + LUT_ROW_AT] = bodyRow(entries, slot, style.recolour);
        entries.placed(slot, at, NO_QUAD);
        chunk.drawn.push(slot);
      } else entries.placed(slot, entries.bodyAt(slot), at);
      if (count > 1) chunk.animated.push(at, slot);
      quad++;
    }
  }
  const corners =
    style.quadDraw === 'corners' ? new Float32Array(quads * QUAD_CORNERS * layout.floats) : null;
  if (corners !== null && quads > 0) copyCorners(records, corners, layout.floats, 0, quads - 1);
  const buffer = new Buffer({
    data: corners ?? records,
    usage: BufferUsage.VERTEX | BufferUsage.COPY_DST | BufferUsage.STATIC,
  });
  const geometry = decorGeometry(buffer, layout, quads, style.quadDraw);
  const mesh: DecorMesh = {
    mesh: new Mesh({ geometry, shader: style.shaders.shaderFor(lane, pages, style) }),
    records,
    corners,
    buffer,
    layout,
    flaggedFrom: Number.POSITIVE_INFINITY,
    flaggedTo: Number.NEGATIVE_INFINITY,
  };
  chunk.meshes.push(mesh);
  container.addChild(mesh.mesh);
}

/** Upload quads `[first, end]` of `mesh`'s records, onto their corners where the mesh draws those. */
function uploadQuads(mesh: DecorMesh, first: number, end: number): void {
  const { records, corners, layout } = mesh;
  const bytes = layout.floats * F32_BYTES * (corners === null ? 1 : QUAD_CORNERS);
  if (corners !== null) copyCorners(records, corners, layout.floats, first, end);
  updateByteRange(mesh.buffer, first * bytes, (end - first + 1) * bytes);
}

/** The mesh and quad quad number `at` of `chunk` names. */
function meshOf(chunk: DecorChunk, at: number): DecorMesh {
  const mesh = chunk.meshes[Math.floor(at / QUAD_STRIDE)];
  if (mesh === undefined) throw new Error(`decor quad ${at} outside its chunk`);
  return mesh;
}

/** Hide quad `at` of `chunk` for good. Its record is uploaded at once, or with `uploads` when that is
 *  flushed. */
export function retireDecorQuad(chunk: DecorChunk, at: number, uploads?: QuadUploads): void {
  const mesh = meshOf(chunk, at);
  const quad = at % QUAD_STRIDE;
  mesh.records[quad * mesh.layout.floats + CLIP_AT + CLIP_COUNT] = HIDDEN_CLIP;
  if (uploads === undefined) uploadQuads(mesh, quad, quad);
  else uploads.add(mesh, quad);
}

/**
 * The quad records a batch of moves rewrote, uploaded once per buffer at the end: a stroke over a forest
 * moves thousands of quads, and one upload call per quad cost more than the bytes.
 */
export class QuadUploads {
  private readonly ranges = new Map<DecorMesh, { first: number; end: number }>();

  add(mesh: DecorMesh, quad: number): void {
    const range = this.ranges.get(mesh);
    if (range === undefined) this.ranges.set(mesh, { first: quad, end: quad });
    else {
      range.first = Math.min(range.first, quad);
      range.end = Math.max(range.end, quad);
    }
  }

  flush(): void {
    for (const [mesh, { first, end }] of this.ranges) uploadQuads(mesh, first, end);
    this.ranges.clear();
  }
}

/**
 * Draw `slot`'s object, placed again with only its lift and shade changed, through the quads `chunk`
 * drew it with. Each quad's feet and shade are rewritten where they lie and join `uploads`, as a build
 * of the object would write them.
 */
export function moveDecorQuads(
  chunk: DecorChunk,
  entries: DecorEntries,
  slot: number,
  uploads: QuadUploads,
): void {
  moveQuad(chunk, entries.bodyAt(slot), entries, slot, uploads);
  const shadow = entries.shadowAt(slot);
  if (shadow !== NO_QUAD) moveQuad(chunk, shadow, entries, slot, uploads);
}

function moveQuad(
  chunk: DecorChunk,
  at: number,
  entries: DecorEntries,
  slot: number,
  uploads: QuadUploads,
): void {
  const mesh = meshOf(chunk, at);
  const quad = at % QUAD_STRIDE;
  writeAnchor(mesh.records, mesh.layout, quad, entries, slot);
  if (mesh.layout === BODY_RECORD) {
    const r = quad * mesh.layout.floats;
    // The object is lit as it was when its batch was built, so the batch stays plain or lit.
    const plain = mesh.records[r + BRIGHTNESS_AT] === PLAIN_QUAD;
    mesh.records[r + BRIGHTNESS_AT] = quadBrightness(plain, entries, slot);
    mesh.records[r + TINT_AT] = entries.tint(slot) ?? NEUTRAL_TINT;
  }
  uploads.add(mesh, quad);
}

/**
 * One decor chunk: flat map objects batched by texture source into meshes, AABB-culled like terrain
 * chunks. The GPU plays every clip; a fog change rewrites the watched flags of the animated quads in
 * view.
 */
export interface DecorChunk {
  readonly container: Container;
  /** The chunk's cast shadows, mounted apart so they sit under the bodies of every chunk. */
  readonly shadowContainer: Container;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly meshes: readonly DecorMesh[];
  /** The animated quads by where they draw. */
  readonly animatedBins: readonly AnimatedBin[];
  /** The slots it batched, in the order it drew their bodies: a later batch of the block takes them in
   *  that order, then the slots that joined the block. */
  readonly members: SlotList;
  /** The meshes of the {@link MapObjectSprite.seeThrough} objects, bodies and cast shadows, drawn over
   *  the rest of their lane. */
  readonly seeThrough: readonly Container[];
}

/** Fade a chunk's see-through meshes to `alpha`; `undefined` draws them solid again. */
export function fadeDecorChunk(chunk: DecorChunk, alpha: number | undefined): void {
  for (const mesh of chunk.seeThrough) mesh.alpha = alpha ?? 1;
}

/** Batch one lane of `slots` into `container`: a still and an animated batch per texture source, in
 *  that order, consecutive batches sharing a mesh of up to {@link PAGE_SAMPLER_SLOTS} pages (quads of one
 *  batch share a page; opacity is per pixel, in the page). */
function buildLane(
  entries: DecorEntries,
  slots: readonly number[],
  lane: DecorLane,
  container: Container,
  style: DecorBatchStyle,
  chunk: ChunkBuild,
): void {
  // One group per page, and per stem on a recoloured page: each stem's quads draw together, in the
  // order the stems first appear in the block.
  const groups = new Map<object, { source: TextureSource; still: number[]; moving: number[] }>();
  for (const slot of slots) {
    const source = laneSource(entries, slot, lane);
    if (source === undefined) continue;
    const frames = entries.frames(slot);
    const first = lane === 'body' ? frames[0] : undefined;
    const key = (first === undefined ? undefined : recolourOf(first)) ?? source;
    let group = groups.get(key);
    if (group === undefined) {
      group = { source, still: [], moving: [] };
      groups.set(key, group);
    }
    (frames.length > 1 ? group.moving : group.still).push(slot);
  }
  let run: BatchSpec[] = [];
  let pages: TextureSource[] = [];
  const flush = (): void => {
    if (run.length > 0) buildRun(entries, run, pages, lane, style, container, chunk);
    run = [];
    pages = [];
  };
  for (const group of groups.values()) {
    const { source } = group;
    for (const batch of [group.still, group.moving]) {
      if (batch.length === 0) continue;
      if (!pages.includes(source) && pages.length === PAGE_SAMPLER_SLOTS) flush();
      if (!pages.includes(source)) pages.push(source);
      run.push({ source, slots: batch });
    }
  }
  flush();
}

/** A world box, in px. */
export interface DecorBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function emptyDecorBounds(): DecorBounds {
  return {
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
}

/** How far every frame an object can show reaches from its feet, its silhouettes included, at one scale
 *  and with one silhouette list. */
interface FrameReach extends DecorBounds {
  readonly shadow: readonly (AtlasFrame | undefined)[] | undefined;
  readonly scale: number;
}

/** The reach last worked out for each body frame list, which the objects of one type share. */
const frameReaches = new WeakMap<readonly AtlasFrame[], FrameReach>();

function frameReachOf(
  frames: readonly AtlasFrame[],
  shadow: readonly (AtlasFrame | undefined)[] | undefined,
  scale: number,
): FrameReach {
  const known = frameReaches.get(frames);
  if (known !== undefined && known.shadow === shadow && known.scale === scale) return known;
  const reach: FrameReach = { ...emptyDecorBounds(), shadow, scale };
  const lanes: readonly [DecorLane, readonly (AtlasFrame | undefined)[]][] = [
    ['body', frames],
    ['shadow', shadow ?? []],
  ];
  for (const [lane, laneFrames] of lanes) {
    const margin = laneMargin(lane);
    for (const frame of laneFrames) {
      if (frame === undefined) continue;
      reach.minX = Math.min(reach.minX, (frame.offsetX - margin) * scale);
      reach.minY = Math.min(reach.minY, (frame.offsetY - margin) * scale);
      reach.maxX = Math.max(reach.maxX, (frame.offsetX + frame.width + margin) * scale);
      reach.maxY = Math.max(reach.maxY, (frame.offsetY + frame.height + margin) * scale);
    }
  }
  frameReaches.set(frames, reach);
  return reach;
}

/** Grow `bounds` over every frame an object of `frames` and `shadow` frames at `scale` standing at
 *  `(x, y)` can show (frames differ a little in size/offset), its silhouettes included. Adding the feet
 *  to the reach bounds what adding them to each frame bounds, as a float sum keeps the order of its
 *  terms. */
export function includeDecorAt(
  bounds: DecorBounds,
  x: number,
  y: number,
  frames: readonly AtlasFrame[],
  shadow: readonly (AtlasFrame | undefined)[] | undefined,
  scale: number,
): void {
  const reach = frameReachOf(frames, shadow, scale);
  bounds.minX = Math.min(bounds.minX, x + reach.minX);
  bounds.minY = Math.min(bounds.minY, y + reach.minY);
  bounds.maxX = Math.max(bounds.maxX, x + reach.maxX);
  bounds.maxY = Math.max(bounds.maxY, y + reach.maxY);
}

/** Animated decor bins partition a chunk into squares of this many tiles a side. */
const ANIMATED_BIN_TILES = 4;
const ANIMATED_BIN_PX = ANIMATED_BIN_TILES * TILE_HALF_W * 2;
/** The numeric key of animated bin `(column, row)`: unique while a row stays within half the stride. */
const BIN_KEY_STRIDE = 0x100000;
/** Ints an animated quad takes in its bin: its number ({@link quadAt}), and the column and row of the
 *  cell its fog is read at. */
const BIN_QUAD_INTS = 3;

/**
 * The animated quads of a chunk whose objects anchor in one square, culled as one box over every frame
 * they can show, so a fog change flags the quads in view rather than the whole chunk.
 */
interface AnimatedBin extends DecorBounds {
  /** {@link BIN_QUAD_INTS} ints a quad. */
  readonly quads: Int32Array;
  /** The fog its quads were last flagged for. */
  clipEpoch: number;
}

/** Sort a chunk's animated quads into bins by their object's anchor. */
function binAnimated(entries: DecorEntries, build: ChunkBuild): AnimatedBin[] {
  const bins = new Map<number, { bounds: DecorBounds; quads: number[] }>();
  const { animated } = build;
  for (let at = 0; at < animated.length; at += 2) {
    const quad = animated[at] ?? 0;
    const slot = animated[at + 1] ?? 0;
    const x = entries.x(slot);
    const y = entries.y(slot);
    const key = Math.floor(x / ANIMATED_BIN_PX) * BIN_KEY_STRIDE + Math.floor(y / ANIMATED_BIN_PX);
    let bin = bins.get(key);
    if (bin === undefined) {
      bin = { bounds: emptyDecorBounds(), quads: [] };
      bins.set(key, bin);
    }
    includeDecorAt(bin.bounds, x, y, entries.frames(slot), entries.shadow(slot)?.frames, entries.scale(slot));
    const cell = screenToCell(x, y);
    bin.quads.push(quad, cell.col, cell.row);
  }
  return Array.from(bins.values(), ({ bounds, quads }) => ({
    ...bounds,
    quads: Int32Array.from(quads),
    clipEpoch: Number.NaN,
  }));
}

/** Batch the decor of `members`, slots of `entries` in paint order, which the chunk keeps as its own.
 *  The caller owns attaching the returned chunk's containers to its layers. */
export function buildDecorChunk(
  entries: DecorEntries,
  members: SlotList,
  style: DecorBatchStyle,
): DecorChunk {
  const bounds = emptyDecorBounds();
  // The see-through objects batch after the rest, so their meshes hold nothing else.
  const solid: number[] = [];
  const faded: number[] = [];
  for (let slot = members.head; slot !== NO_SLOT; slot = entries.next(slot)) {
    includeDecorAt(
      bounds,
      entries.x(slot),
      entries.y(slot),
      entries.frames(slot),
      entries.shadow(slot)?.frames,
      entries.scale(slot),
    );
    (entries.seeThrough(slot) ? faded : solid).push(slot);
  }
  const container = new Container();
  const shadowContainer = new Container();
  const build: ChunkBuild = { meshes: [], animated: [], drawn: [] };
  const seeThrough: Container[] = [];
  for (const part of [solid, faded]) {
    if (part.length === 0) continue;
    const bodies = container.children.length;
    const shadows = shadowContainer.children.length;
    buildLane(entries, part, 'body', container, style, build);
    buildLane(entries, part, 'shadow', shadowContainer, style, build);
    if (part === faded)
      seeThrough.push(...container.children.slice(bodies), ...shadowContainer.children.slice(shadows));
  }
  style.clips.table.upload();
  entries.relink(members, build.drawn);
  return {
    container,
    shadowContainer,
    ...bounds,
    meshes: build.meshes,
    animatedBins: binAnimated(entries, build),
    members,
    seeThrough,
  };
}

/** Free a chunk's meshes, their records and its containers. The page sources, the shaders and the
 *  shared quad indices outlive it. */
export function destroyDecorChunk(chunk: DecorChunk): void {
  for (const { mesh, buffer } of chunk.meshes) {
    mesh.geometry.destroy();
    buffer.destroy();
  }
  chunk.container.destroy({ children: true });
  chunk.shadowContainer.destroy({ children: true });
}

/**
 * Flag a visible chunk's animated quads in `vp` watched or not by their cells' fog, each bin once per
 * fog answer (`fogEpoch`; undefined asks every time): a quad on ground the viewer does not watch shows
 * its fixed-clock frame. Without fog the GPU plays every clip and nothing is written. Quads outside `vp`
 * keep their flags until a frame shows them, so the work follows the screen, not the chunk.
 */
export function animateDecorChunk(
  chunk: DecorChunk,
  vp: Viewport,
  fogStateOfCell: ((cellX: number, cellY: number) => number) | undefined,
  fogEpoch?: number,
): void {
  if (fogStateOfCell === undefined) return;
  const fog = fogEpoch ?? Number.NaN;
  for (const bin of chunk.animatedBins) {
    if (bin.clipEpoch === fog || !aabbIntersects(vp, bin)) continue;
    bin.clipEpoch = fog;
    flagWatched(chunk.meshes, bin.quads, fogStateOfCell);
  }
  for (const mesh of chunk.meshes) {
    if (mesh.flaggedFrom > mesh.flaggedTo) continue;
    uploadQuads(mesh, mesh.flaggedFrom, mesh.flaggedTo);
    mesh.flaggedFrom = Number.POSITIVE_INFINITY;
    mesh.flaggedTo = Number.NEGATIVE_INFINITY;
  }
}

/** Flag each of a bin's quads watched or not by its cell's fog, its clip scale's sign. */
function flagWatched(
  meshes: readonly DecorMesh[],
  quads: Int32Array,
  fogStateOfCell: (cellX: number, cellY: number) => number,
): void {
  for (let at = 0; at < quads.length; at += BIN_QUAD_INTS) {
    const number = quads[at] ?? 0;
    const mesh = meshes[Math.floor(number / QUAD_STRIDE)];
    if (mesh === undefined) continue;
    const quad = number % QUAD_STRIDE;
    const clip = quad * mesh.layout.floats + CLIP_AT;
    if (mesh.records[clip + CLIP_COUNT] === HIDDEN_CLIP) continue;
    const scale = mesh.records[clip + CLIP_SCALE] ?? 0;
    const watched = fogStateOfCell(quads[at + 1] ?? 0, quads[at + 2] ?? 0) === FOG_STATE.VISIBLE;
    if (scale > 0 === watched) continue;
    mesh.records[clip + CLIP_SCALE] = -scale;
    mesh.flaggedFrom = Math.min(mesh.flaggedFrom, quad);
    mesh.flaggedTo = Math.max(mesh.flaggedTo, quad);
  }
}
