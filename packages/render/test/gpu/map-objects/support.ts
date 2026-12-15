import { type Container, Mesh, type Texture } from 'pixi.js';
import type { Viewport } from '../../../src/data/projection/index.js';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import type { DecorChunk } from '../../../src/gpu/map-objects/decor-batch.js';
import { CLIP_FLOATS, HIDDEN_CLIP } from '../../../src/gpu/map-objects/decor-clip.js';
import { type DecorSlots, NO_SLOT } from '../../../src/gpu/map-objects/decor-slots.js';
import type { MapObjectLayer, MapObjectSprite } from '../../../src/gpu/map-objects/index.js';

/**
 * The {@link MapObjectLayer}'s GPU state is the only place its decisions are observable, so these read
 * its batch geometry and attached sprites directly and own that coupling for every spec.
 */

/** Same size, distinct `x`, so the pose in play is readable off a bound frame or a written quad's UVs. */
export const FRAME_0: AtlasFrame = { x: 0, y: 0, width: 8, height: 8, offsetX: 0, offsetY: 0 };
export const FRAME_1: AtlasFrame = { x: 8, y: 0, width: 8, height: 8, offsetX: 0, offsetY: 0 };

/** Frames everything the tests place; their world coords are single-digit px. */
export const WIDE: Viewport = { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 };

/** The decor container's first batch mesh. */
export function decorBodyMesh(layer: MapObjectLayer): Mesh {
  const mesh = layer.decorContainer.children[0]?.children[0];
  if (!(mesh instanceof Mesh)) throw new Error('expected a decor batch mesh');
  return mesh;
}

/** The layer's decor chunks by key, which hold its records' slots and the chunks' bounds. */
export function decorChunksOf(layer: MapObjectLayer): ReadonlyMap<string, DecorChunk> {
  return (layer as unknown as { decorChunks: ReadonlyMap<string, DecorChunk> }).decorChunks;
}

/** The objects `chunk` of `layer` batched, in its paint order: a sprite as itself, a row as the sprite
 *  it stands for. */
export function decorMembers(layer: MapObjectLayer, chunk: DecorChunk): MapObjectSprite[] {
  const { slots } = layer as unknown as { slots: DecorSlots };
  const members: MapObjectSprite[] = [];
  for (let slot = chunk.members.head; slot !== NO_SLOT; slot = slots.next(slot))
    members.push(slots.spriteOf(slot) ?? slots.rowSprite(slot));
  return members;
}

/** Every object the layer's decor chunks batched. */
export function batchedDecor(layer: MapObjectLayer): MapObjectSprite[] {
  return [...decorChunksOf(layer).values()].flatMap((chunk) => decorMembers(layer, chunk));
}

/** A collapsed quad's corners. */
const COLLAPSED = [0, 0, 0, 0, 0, 0, 0, 0];

/** The corners every quad of the first decor mesh draws now, a collapsed one's as zeros. */
export function decorPositions(layer: MapObjectLayer): number[] {
  const mesh = decorBodyMesh(layer);
  return Array.from(
    { length: mesh.geometry.instanceCount },
    (_, quad) => drawnDecorQuad(mesh, quad)?.positions ?? COLLAPSED,
  ).flat();
}

/** The UVs every quad of the first decor mesh draws now, a collapsed one's as zeros: its frame pick. */
export function decorUVs(layer: MapObjectLayer): number[] {
  const mesh = decorBodyMesh(layer);
  return Array.from(
    { length: mesh.geometry.instanceCount },
    (_, quad) => drawnDecorQuad(mesh, quad)?.uvs ?? COLLAPSED,
  ).flat();
}

/** `floats` floats of instanced attribute `name` of quad `quad`. */
export function quadField(mesh: Mesh, name: string, quad: number, floats: number): number[] {
  const attribute = mesh.geometry.getAttribute(name);
  if (attribute === undefined) throw new Error(`expected attribute ${name}`);
  const data = attribute.buffer.data as Float32Array;
  const at = (quad * (attribute.stride ?? 0) + (attribute.offset ?? 0)) / Float32Array.BYTES_PER_ELEMENT;
  return [...data.slice(at, at + floats)];
}

/** A body quad's shade: its brightness, tint, LUT row and page. */
export function decorShade(
  mesh: Mesh,
  quad: number,
): { brightness: number; tint: number; lutRow: number; page: number } {
  const [brightness = 0, tint = 0, lutRow = 0, page = 0] = quadField(mesh, 'aShade', quad, 4);
  return { brightness, tint, lutRow, page };
}

export interface TallSprite {
  readonly x: number;
  readonly y: number;
  readonly tint: number;
  readonly frameX: number;
  readonly zIndex: number;
  readonly visible: boolean;
}

/** The tall sprites attached to the layer's sprite container, in child order; empty while hidden. */
export function tallSprites(spriteLayer: Container): TallSprite[] {
  return spriteLayer.children.map((c) => {
    const spr = c as unknown as {
      x: number;
      y: number;
      tint: number;
      texture: Texture;
      zIndex: number;
      visible: boolean;
    };
    return {
      x: spr.x,
      y: spr.y,
      tint: spr.tint,
      frameX: spr.texture.frame.x,
      zIndex: spr.zIndex,
      visible: spr.visible,
    };
  });
}

/** The frame `decorClipFrame` picks: `count` is signed as in `aClip`. */
function clipFrameIndex(count: number, start: number, tick: number): number {
  const frames = Math.abs(count);
  return count < 0 ? Math.min(Math.max(tick - start, 0), frames - 1) : (tick + start) % frames;
}

/** The tick a clip plays at: the frame tick while its cell is watched or the fog is off, else 0. */
function clipTick(scale: number, tick: number, fogOn: boolean): number {
  return scale > 0 || !fogOn ? tick : 0;
}

/** What the GPU draws of one quad of a decor mesh at `tick`: its corners, UVs and frame bounds as the
 *  vertex shader places them, null for a collapsed quad. Mirrors `decorClipVertex`, which a browser test
 *  holds to the placement of a sprite of the frame. */
export interface DrawnDecorQuad {
  readonly positions: number[];
  readonly uvs: number[];
  readonly bounds: number[];
}

const QUAD_CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;
const CLIP_ENTRY_TEXELS = 3;
const RGBA = 4;

/** The clock and fog switch a decor mesh's clips play by now. */
function clipClock(mesh: Mesh): { tick: number; fogOn: boolean } {
  const uniforms = (
    mesh.shader?.resources as { decorClipVars?: { uniforms: { uDecorTick: number; uDecorFog: number } } }
  )?.decorClipVars?.uniforms;
  return { tick: uniforms?.uDecorTick ?? 0, fogOn: (uniforms?.uDecorFog ?? 0) > 0 };
}

/** Quad `quad` of `mesh` as drawn at `tick` with the fog on or off, by default the mesh's own clock. */
export function drawnDecorQuad(
  mesh: Mesh,
  quad: number,
  tick = clipClock(mesh).tick,
  fogOn = clipClock(mesh).fogOn,
): DrawnDecorQuad | null {
  const [entry = 0, count = 0, start = 0, scale = 0] = quadField(mesh, 'aClip', quad, CLIP_FLOATS);
  if (count === HIDDEN_CLIP) return null;
  const table = (mesh.shader?.resources as { uDecorFrames?: { resource: Float32Array } } | undefined)
    ?.uDecorFrames?.resource;
  if (table === undefined) throw new Error('expected a clip table');
  const frame = clipFrameIndex(count, start, clipTick(scale, tick, fogOn));
  const texel = (entry + frame) * CLIP_ENTRY_TEXELS * RGBA;
  const [x, y, w, h] = [...table.slice(texel, texel + RGBA)] as [number, number, number, number];
  if (w <= 0) return null;
  const uvRect = [...table.slice(texel + RGBA, texel + 2 * RGBA)] as [number, number, number, number];
  const [ax = 0, ay = 0] = quadField(mesh, 'aAnchor', quad, 2);
  const size = Math.abs(scale);
  const toF32 = Math.fround;
  return {
    positions: QUAD_CORNERS.flatMap(([fx, fy]) => [
      toF32(toF32(ax + x * size) + fx * w * size),
      toF32(toF32(ay + y * size) + fy * h * size),
    ]),
    uvs: QUAD_CORNERS.flatMap(([fx, fy]) => [
      fx === 0 ? uvRect[0] : uvRect[2],
      fy === 0 ? uvRect[1] : uvRect[3],
    ]),
    bounds: [...table.slice(texel + 2 * RGBA, texel + 3 * RGBA)],
  };
}
