import { Container, type Mesh, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { LightSiteList } from '../../../src/data/lighting/light-sites.js';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';
import { decorChunksOf, decorPositions, FRAME_0, FRAME_1, tallSprites, WIDE } from './support.js';

/**
 * A terrain edit moves the objects standing on it where they lie: the layer must then hold exactly
 * what a load of the moved records builds.
 */

useHeadlessShaderContext();

const FRAME_2: AtlasFrame = { ...FRAME_0, x: 16, offsetX: -3, offsetY: -2 };
const LOOP = [FRAME_0, FRAME_1, FRAME_2];
const PAGE_A = Texture.WHITE.source;
const PAGE_B = new TextureSource({ width: 64, height: 32 });
const SHADOW_PAGE = new TextureSource({ width: 32, height: 32 });
/** Past the first decor chunk along x. */
const SECOND_CHUNK_X = 3000;
/** The tick a one-shot clip starts on, after the ticks the test first draws. */
const CLIP_START = 5;
/** A tick after that clip ended into its resting still. */
const AFTER_CLIP = CLIP_START + LOOP.length + 1;

function decor(x: number, overrides: Partial<MapObjectSprite> = {}): MapObjectSprite {
  return { x, y: 40, source: PAGE_A, frames: [FRAME_0], scale: 1, decor: true, phase: 0, ...overrides };
}

const rest = decor(200, { source: PAGE_B, brightness: 1.05, lift: 3 });
/** One of each way the layer batches an object, each with a lift and, where shaded, a shade. */
const placed: readonly MapObjectSprite[] = [
  decor(0, { lift: 10 }),
  decor(40, { frames: LOOP, phase: 1, lift: 6 }),
  decor(80, { source: PAGE_B, brightness: 1.1, lift: 4 }),
  decor(120, {
    source: PAGE_B,
    frames: LOOP,
    brightness: 0.9,
    shadow: { source: SHADOW_PAGE, frames: [FRAME_0, FRAME_1, undefined] },
  }),
  decor(160, { seeThrough: true, brightness: 1, lift: 2 }),
  decor(200, { source: PAGE_B, frames: LOOP, brightness: 1, lift: 3, once: { from: CLIP_START, rest } }),
  decor(240, { light: 'fire', lift: 8 }),
  decor(280, { decor: false, brightness: 0.8, lift: 5, shadow: { source: SHADOW_PAGE, frames: [FRAME_1] } }),
  decor(320, { decor: false, frames: LOOP, lift: 7 }),
  decor(SECOND_CHUNK_X, { source: PAGE_B, brightness: 1.2, lift: 1 }),
  decor(SECOND_CHUNK_X + 40),
];
/** Off the edited ground. */
const unmoved = decor(360, { lift: 9 });
/** How much higher each moved record stands than the one before it, and its shade after the edit. */
const RAISE_PX = 2;
const SHADE_SCALE = 0.75;

/** Each record placed again on raised ground, shaded anew, a clip with its resting still; the first
 *  record sinks to the flat. */
function raised(): Map<MapObjectSprite, MapObjectSprite> {
  const moves = new Map<MapObjectSprite, MapObjectSprite>();
  placed.forEach((from, i) => {
    const { lift: _lift, ...flat } = from;
    const lift = (from.lift ?? 0) + RAISE_PX * (i + 1);
    const to: MapObjectSprite = i === 0 ? flat : { ...from, lift };
    moves.set(
      from,
      from.once === undefined
        ? { ...to, ...(from.brightness !== undefined ? { brightness: from.brightness * SHADE_SCALE } : {}) }
        : { ...to, once: { from: CLIP_START, rest: { ...rest, lift } } },
    );
  });
  return moves;
}

/** Every attribute of a mesh, and how it samples its page. */
function meshState(mesh: Mesh, pages: readonly TextureSource[]) {
  const geometry = mesh.geometry;
  return {
    attributes: Object.fromEntries(
      Object.entries(geometry.attributes).map(([name, attribute]) => [
        name,
        [...(attribute.buffer.data as Float32Array)],
      ]),
    ),
    indices: [...geometry.indexBuffer.data],
    alpha: mesh.alpha,
    page: mesh.shader === null ? pages.indexOf(mesh.texture.source) : 'paged',
  };
}

/**
 * What the layer draws and holds, its records named by their place in `records`: every decor mesh,
 * each chunk's bounds, quads and animated and clipped slots, the tall sprites and the fires.
 */
function layerState(layer: MapObjectLayer, spriteLayer: Container, records: readonly MapObjectSprite[]) {
  const pages = [PAGE_A, PAGE_B, SHADOW_PAGE];
  const id = (obj: MapObjectSprite | null): number | null => (obj === null ? null : records.indexOf(obj));
  const meshes = (lane: Container) =>
    lane.children.map((chunk) => chunk.children.map((mesh) => meshState(mesh as Mesh, pages)));
  const lights = new LightSiteList();
  layer.collectLights(WIDE, lights);
  return {
    bodies: meshes(layer.decorContainer),
    shadows: meshes(layer.decorShadowContainer),
    chunks: [...decorChunksOf(layer)].map(([key, chunk]) => ({
      key,
      bounds: [chunk.minX, chunk.minY, chunk.maxX, chunk.maxY],
      quads: [...chunk.quads.keys()].map(id),
      animated: chunk.animated.map((batch) => ({
        lane: batch.lane,
        objects: batch.objects.map(id),
        written: batch.written.map((frame) => (frame === undefined ? null : LOOP.indexOf(frame))),
        firstQuad: batch.firstQuad,
      })),
      clipped: chunk.clipped.map((batch) => ({
        objects: batch.objects.map(id),
        firstQuad: batch.firstQuad,
        watched: [...batch.watched],
      })),
      bins: chunk.animatedBins.map((bin) => ({
        bounds: [bin.minX, bin.minY, bin.maxX, bin.maxY],
        runs: bin.runs.map((run) => ({ quads: run.quads, cells: [...run.cells] })),
        clipRuns: bin.clipRuns.map((run) => ({ quads: run.quads, cells: [...run.cells] })),
      })),
    })),
    // The sorted layer paints by depth, so attach order is no part of the picture.
    tall: tallSprites(spriteLayer).sort((a, b) => a.zIndex - b.zIndex),
    lights: lights.sites.map(({ x, y }) => [x, y]).sort(([a = 0], [b = 0]) => a - b),
  };
}

function loaded(records: readonly MapObjectSprite[]) {
  const spriteLayer = new Container();
  const layer = new MapObjectLayer(spriteLayer, new TextureCache());
  layer.set(records);
  return { layer, spriteLayer };
}

describe('MapObjectLayer.move', () => {
  it('holds what a load of the moved records builds, on every later tick too', () => {
    const moves = raised();
    const edited = [...placed.map((obj) => moves.get(obj) ?? obj), unmoved];
    const moved = loaded([...placed, unmoved]);
    moved.layer.update(WIDE, 2);
    moved.layer.move(moves);
    const fresh = loaded(edited);
    const records = [...edited, ...edited.flatMap((obj) => obj.once?.rest ?? [])];
    for (const tick of [2, 3, AFTER_CLIP]) {
      moved.layer.update(WIDE, tick);
      fresh.layer.update(WIDE, tick);
      expect(layerState(moved.layer, moved.spriteLayer, records)).toEqual(
        layerState(fresh.layer, fresh.spriteLayer, records),
      );
    }
  });

  it('draws a record that batches otherwise than its old one as a load would, here newly shaded', () => {
    const from = decor(0);
    const to = { ...from, brightness: 0.5, lift: 5 };
    const { layer } = loaded([from]);
    layer.move(new Map([[from, to]]));
    const mesh = layer.decorContainer.children[0]?.children[0] as Mesh | undefined;
    expect([...((mesh?.geometry.attributes.aBrightness?.buffer.data as Float32Array) ?? [])]).toEqual([
      0.5, 0.5, 0.5, 0.5,
    ]);
    expect(decorPositions(layer)[1]).toBe(from.y - 5);
  });

  it('leaves an object the layer gave up gone', () => {
    const from = decor(0);
    const kept = decor(100);
    const { layer } = loaded([from, kept]);
    layer.remove(from);
    layer.move(new Map([[from, { ...from, lift: 5 }]]));
    expect([...decorPositions(layer).slice(0, 8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect([...decorChunksOf(layer).values()].flatMap((chunk) => [...chunk.quads.keys()])).toEqual([kept]);
  });
});
