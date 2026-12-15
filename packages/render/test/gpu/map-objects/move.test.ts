import { ATLAS_PALETTE_BYTES } from '@open-northland/formats/atlas/paletted-sheet';
import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import { type Buffer, Container, type Mesh, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { LightSiteList } from '../../../src/data/lighting/light-sites.js';
import { halfCellToScreenX, halfCellToScreenY, type Viewport } from '../../../src/data/projection/index.js';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import type { DecorHandle, DecorLook, DecorRow } from '../../../src/gpu/map-objects/decor-slots.js';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { DECOR_REBATCH_OBJECTS } from '../../../src/gpu/map-objects/map-object-layer.js';
import {
  RecolouredPageSource,
  registerRecolouredFrames,
} from '../../../src/gpu/textures/recoloured-pages.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';
import { decorChunksOf, FRAME_0, FRAME_1, tallSprites, WIDE } from './support.js';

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
/** A recoloured stem's page and frame, which draw through the shaded mesh without a shade of their own. */
const STEM_PAGE_SIDE = 16;
/** An indexed page's texel: its palette index and its coverage. */
const INDEXED_TEXEL_BYTES = 2;
const STEM_PAGE = new RecolouredPageSource(
  sparseIndexedSheet(
    new Uint8Array(STEM_PAGE_SIDE * STEM_PAGE_SIDE * INDEXED_TEXEL_BYTES),
    STEM_PAGE_SIDE,
    STEM_PAGE_SIDE,
  ),
);
const STEM_FRAME: AtlasFrame = { ...FRAME_0 };
registerRecolouredFrames([STEM_FRAME], new Uint8Array(ATLAS_PALETTE_BYTES));
/** An author's tint, 0xRRGGBB: darker red, greener, half blue. */
const AUTHOR_TINT = 0x60a040;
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
  decor(260, { source: STEM_PAGE, frames: [STEM_FRAME], lift: 4 }),
  decor(280, { decor: false, brightness: 0.8, lift: 5, shadow: { source: SHADOW_PAGE, frames: [FRAME_1] } }),
  decor(320, { decor: false, frames: LOOP, lift: 7 }),
  decor(300, { source: PAGE_B, tint: AUTHOR_TINT, lift: 2 }),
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
    // A chunk a cull built later is held as one built at once.
    chunks: [...decorChunksOf(layer)]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, chunk]) => ({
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

/** Each decor attribute buffer with a copy of its data and its upload count. */
function buffersOf(layer: MapObjectLayer): Map<Buffer, { name: string; data: number[]; updates: number }> {
  const buffers = new Map<Buffer, { name: string; data: number[]; updates: number }>();
  for (const lane of [layer.decorContainer, layer.decorShadowContainer])
    for (const chunk of lane.children)
      for (const mesh of chunk.children)
        for (const [name, attribute] of Object.entries((mesh as Mesh).geometry.attributes)) {
          const { buffer } = attribute;
          buffers.set(buffer, { name, data: [...(buffer.data as Float32Array)], updates: buffer._updateID });
        }
  return buffers;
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
    const before = buffersOf(moved.layer);
    moved.layer.move(moves);
    // Every attribute the move rewrote is queued for upload over every float it rewrote, in one upload.
    const unqueued = [...before].filter(([buffer, held]) => {
      const data = buffer.data as Float32Array;
      const first = buffer._updateOffset / data.BYTES_PER_ELEMENT;
      const end = first + buffer._updateSize / data.BYTES_PER_ELEMENT;
      const queued = buffer._updateID === held.updates + 1;
      return [...data].some((v, i) => v !== held.data[i] && (!queued || i < first || i >= end));
    });
    expect(unqueued.map(([, held]) => held.name)).toEqual([]);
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
    const to = { ...from, brightness: SHADE_SCALE, lift: RAISE_PX };
    const moved = loaded([from]);
    moved.layer.move(new Map([[from, to]]));
    const fresh = loaded([to]);
    expect(layerState(moved.layer, moved.spriteLayer, [to])).toEqual(
      layerState(fresh.layer, fresh.spriteLayer, [to]),
    );
  });

  it('draws a record newly tinted as a load would', () => {
    const from = decor(0);
    const to = { ...from, tint: AUTHOR_TINT };
    const moved = loaded([from]);
    moved.layer.move(new Map([[from, to]]));
    const fresh = loaded([to]);
    expect(layerState(moved.layer, moved.spriteLayer, [to])).toEqual(
      layerState(fresh.layer, fresh.spriteLayer, [to]),
    );
  });

  it('rewrites a shaded record newly tinted where it lies, its tint written and uploaded', () => {
    const from = decor(0, { source: PAGE_B, brightness: 1 });
    const to = { ...from, tint: AUTHOR_TINT };
    const moved = loaded([from]);
    const before = buffersOf(moved.layer);
    moved.layer.move(new Map([[from, to]]));
    const tints = [...before].filter(([, held]) => held.name === 'aTint');
    expect(tints).toHaveLength(1);
    for (const [buffer, held] of tints) {
      expect(new Set(buffer.data as Float32Array)).toEqual(new Set([AUTHOR_TINT]));
      expect(buffer._updateID).toBeGreaterThan(held.updates);
    }
    const fresh = loaded([to]);
    expect(layerState(moved.layer, moved.spriteLayer, [to])).toEqual(
      layerState(fresh.layer, fresh.spriteLayer, [to]),
    );
  });

  it('moves a clip that already gave way to its resting still as a load of the moved clip would', () => {
    const still = decor(0, { source: PAGE_B, brightness: 1, lift: 3 });
    const clip = decor(0, {
      source: PAGE_B,
      frames: LOOP,
      brightness: 1,
      lift: 3,
      once: { from: 0, rest: still },
    });
    const neighbour = decor(40, { lift: 2 });
    const to = { ...clip, lift: 9, once: { from: 0, rest: { ...still, lift: 9 } } };
    const ended = LOOP.length + 1;
    const moved = loaded([clip, neighbour]);
    moved.layer.update(WIDE, ended);
    moved.layer.move(new Map([[clip, to]]));
    const fresh = loaded([to, neighbour]);
    const records = [to, neighbour, to.once.rest];
    for (const tick of [ended, ended + 1]) {
      moved.layer.update(WIDE, tick);
      fresh.layer.update(WIDE, tick);
      expect(layerState(moved.layer, moved.spriteLayer, records)).toEqual(
        layerState(fresh.layer, fresh.spriteLayer, records),
      );
    }
  });

  it('leaves an object the layer gave up gone', () => {
    const from = decor(0);
    const kept = decor(100);
    const { layer } = loaded([from, kept]);
    layer.remove(from);
    layer.move(new Map([[from, { ...from, lift: RAISE_PX }]]));
    expect([...decorChunksOf(layer).values()].flatMap((chunk) => [...chunk.quads.keys()])).toEqual([kept]);
  });
});

/** A view that meets no record, and one that meets every record. */
const NOWHERE: Viewport = { minX: -1e6, minY: -1e6, maxX: -1e6 + 1, maxY: -1e6 + 1 };
const EVERYWHERE: Viewport = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };

/** A layer whose decor blocks wait for a cull. */
function waiting(records: readonly MapObjectSprite[]) {
  const spriteLayer = new Container();
  const layer = new MapObjectLayer(spriteLayer, new TextureCache());
  layer.add(records, 'whenShown');
  return { layer, spriteLayer };
}

describe('MapObjectLayer decor that waits for a cull', () => {
  const records = [...placed, unmoved];
  const named = [...records, ...records.flatMap((obj) => obj.once?.rest ?? [])];

  it('batches a block once a cull shows it, laid in the order a load lays the chunks', () => {
    const lazy = waiting(records);
    expect(decorChunksOf(lazy.layer).size).toBe(0);
    lazy.layer.update({ minX: SECOND_CHUNK_X, minY: 0, maxX: SECOND_CHUNK_X + 1, maxY: 100 }, 2);
    expect([...decorChunksOf(lazy.layer).values()].flatMap((chunk) => [...chunk.quads.keys()])).toEqual(
      placed.slice(-2),
    );
    lazy.layer.update(EVERYWHERE, 2);
    const eager = loaded(records);
    eager.layer.update(EVERYWHERE, 2);
    expect(layerState(lazy.layer, lazy.spriteLayer, named)).toEqual(
      layerState(eager.layer, eager.spriteLayer, named),
    );
  });

  it('moves, removes and ends the clips of waiting records as a load of what stands then builds', () => {
    const moves = raised();
    const lazy = waiting(records);
    lazy.layer.move(moves);
    lazy.layer.remove(unmoved);
    lazy.layer.update(NOWHERE, AFTER_CLIP);
    lazy.layer.update(EVERYWHERE, AFTER_CLIP);
    const edited = placed.map((obj) => moves.get(obj) ?? obj);
    const eager = loaded(edited);
    eager.layer.update(EVERYWHERE, AFTER_CLIP);
    const all = [...edited, ...edited.flatMap((obj) => obj.once?.rest ?? [])];
    expect(layerState(lazy.layer, lazy.spriteLayer, all)).toEqual(
      layerState(eager.layer, eager.spriteLayer, all),
    );
  });

  it('takes a waiting block away once its last record goes', () => {
    const lone = decor(SECOND_CHUNK_X * 2);
    const lazy = waiting([lone]);
    lazy.layer.remove(lone);
    lazy.layer.update(WIDE, 0);
    expect(lazy.layer.decorContainer.children).toEqual([]);
  });

  it('adds to a batched block once a cull shows it, as a load of what stands then builds', () => {
    const [kept, gone] = [decor(20, { lift: 1 }), decor(60, { source: PAGE_B, lift: 2 })];
    const far = decor(SECOND_CHUNK_X * 2);
    const grown = loaded(records);
    grown.layer.update(EVERYWHERE, 2);
    grown.layer.add([kept, gone, far], 'whenShown');
    grown.layer.remove(gone);
    grown.layer.remove(unmoved);
    const moves = raised();
    grown.layer.move(moves);
    const batched = () =>
      [...decorChunksOf(grown.layer).values()].flatMap((chunk) => [...chunk.quads.keys()]);
    expect(batched()).not.toContain(kept);
    grown.layer.update(EVERYWHERE, AFTER_CLIP);
    const edited = [...placed.map((obj) => moves.get(obj) ?? obj), kept, far];
    const eager = loaded(edited);
    eager.layer.update(EVERYWHERE, AFTER_CLIP);
    const all = [...edited, ...edited.flatMap((obj) => obj.once?.rest ?? [])];
    expect(layerState(grown.layer, grown.spriteLayer, all)).toEqual(
      layerState(eager.layer, eager.spriteLayer, all),
    );
    expect(batched()).toContain(kept);
  });

  it('keeps an addition waiting when its block loses the batched records, and batches it alone', () => {
    const [first, added] = [decor(0), decor(40, { source: PAGE_B })];
    const grown = loaded([first]);
    grown.layer.add([added], 'whenShown');
    grown.layer.remove(first);
    expect(decorChunksOf(grown.layer).size).toBe(0);
    grown.layer.update(WIDE, 0);
    const eager = loaded([added]);
    eager.layer.update(WIDE, 0);
    expect(layerState(grown.layer, grown.spriteLayer, [added])).toEqual(
      layerState(eager.layer, eager.spriteLayer, [added]),
    );
  });

  it('batches the grown blocks a cull shows a frame’s share at a time', () => {
    const blocks = [0, SECOND_CHUNK_X];
    const share = DECOR_REBATCH_OBJECTS / blocks.length + 1;
    const grown = loaded(blocks.map((x) => decor(x)));
    const added = blocks.flatMap((x) => Array.from({ length: share }, (_, at) => decor(x + 1 + (at % 40))));
    grown.layer.add(added, 'whenShown');
    const sizes = () => [...decorChunksOf(grown.layer).values()].map((chunk) => chunk.quads.size).sort();
    grown.layer.update(EVERYWHERE, 0);
    expect(sizes()).toEqual([1, share + 1]);
    grown.layer.update(EVERYWHERE, 0);
    expect(sizes()).toEqual([share + 1, share + 1]);
  });
});

/** The sprite a loader places for what `row` holds, its shade in the single precision the layer keeps
 *  it in, as the batch attribute that draws it does. */
function rowSprite(row: DecorRow): MapObjectSprite {
  const { look } = row;
  return {
    x: halfCellToScreenX(row.hx, row.hy),
    y: halfCellToScreenY(row.hy),
    source: look.source,
    frames: look.frames,
    scale: 1,
    decor: true,
    phase: row.phase,
    ...(look.shadow !== undefined ? { shadow: look.shadow } : {}),
    ...(look.seeThrough !== undefined ? { seeThrough: look.seeThrough } : {}),
    ...(row.lift !== 0 ? { lift: row.lift } : {}),
    ...(row.brightness !== undefined ? { brightness: Math.fround(row.brightness) } : {}),
    ...(row.tint !== undefined ? { tint: row.tint } : {}),
  };
}

describe('MapObjectLayer decor rows', () => {
  const still: DecorLook = { source: PAGE_A, frames: [FRAME_0] };
  const looped: DecorLook = {
    source: PAGE_B,
    frames: LOOP,
    shadow: { source: SHADOW_PAGE, frames: [FRAME_0, FRAME_1, undefined] },
  };
  const stem: DecorLook = { source: STEM_PAGE, frames: [STEM_FRAME] };
  const faded: DecorLook = { source: PAGE_A, frames: [FRAME_0], seeThrough: true };
  /** Past the first decor chunk along x. */
  const FAR_HX = 90;
  const row = (fields: Omit<DecorRow, 'brightness' | 'tint'> & Partial<DecorRow>): DecorRow => ({
    brightness: undefined,
    tint: undefined,
    ...fields,
  });
  const rows: readonly DecorRow[] = [
    row({ look: still, hx: 0, hy: 4, phase: 4, lift: 10 }),
    row({ look: looped, hx: 2, hy: 4, phase: 6, lift: 0, brightness: 0.9 }),
    row({ look: stem, hx: 4, hy: 5, phase: 9, lift: 4 }),
    row({ look: faded, hx: 6, hy: 4, phase: 10, lift: 2, brightness: 1 }),
    row({ look: still, hx: 8, hy: 4, phase: 12, lift: 2, tint: AUTHOR_TINT }),
    row({ look: still, hx: FAR_HX, hy: 4, phase: 94, lift: 1, brightness: 1.2 }),
    row({ look: looped, hx: FAR_HX + 2, hy: 5, phase: 97, lift: 3 }),
  ];
  /** The first chunk's rows alone. */
  const NEAR: Viewport = { minX: 0, minY: 0, maxX: 1, maxY: 100 };
  const drawnBy = (layer: MapObjectLayer, handles: readonly DecorHandle[]) =>
    handles.map((handle) => layer.rowSprite(handle));
  const waitingRows = (entries: readonly DecorRow[]) => {
    const spriteLayer = new Container();
    const layer = new MapObjectLayer(spriteLayer, new TextureCache());
    return { layer, spriteLayer, handles: layer.add(entries, 'whenShown') };
  };

  it('batches rows once a cull shows them, as a load of the sprites they stand for builds', () => {
    const lazy = waitingRows(rows);
    expect(decorChunksOf(lazy.layer).size).toBe(0);
    lazy.layer.update(EVERYWHERE, 2);
    const sprites = rows.map(rowSprite);
    const eager = loaded(sprites);
    eager.layer.update(EVERYWHERE, 2);
    expect(drawnBy(lazy.layer, lazy.handles)).toEqual(sprites);
    expect(layerState(lazy.layer, lazy.spriteLayer, drawnBy(lazy.layer, lazy.handles))).toEqual(
      layerState(eager.layer, eager.spriteLayer, sprites),
    );
  });

  it('moves rows batched and waiting, and removes waiting ones, as a load of what stands then builds', () => {
    const lazy = waitingRows(rows);
    lazy.layer.update(NEAR, 2);
    const moved = new Map<DecorHandle, DecorRow>();
    rows.forEach((row, i) => {
      const brightness = row.brightness === undefined ? {} : { brightness: row.brightness * SHADE_SCALE };
      moved.set(lazy.handles[i] ?? -1, { ...row, lift: row.lift + RAISE_PX * (i + 1), ...brightness });
    });
    const gone = lazy.handles.at(-1) ?? -1;
    moved.delete(gone);
    lazy.layer.change([], new Map(), [], 'whenShown', { removed: [gone], moved });
    lazy.layer.update(EVERYWHERE, 2);
    const edited = rows.slice(0, -1).map((row, i) => rowSprite(moved.get(lazy.handles[i] ?? -1) ?? row));
    const eager = loaded(edited);
    eager.layer.update(EVERYWHERE, 2);
    const handles = lazy.handles.slice(0, -1);
    expect(layerState(lazy.layer, lazy.spriteLayer, drawnBy(lazy.layer, handles))).toEqual(
      layerState(eager.layer, eager.spriteLayer, edited),
    );
  });

  it('takes a batched row out of its chunk and a waiting one out of its block', () => {
    const lazy = waitingRows(rows);
    lazy.layer.update(NEAR, 2);
    const [near = -1] = lazy.handles;
    const far = lazy.handles.at(-1) ?? -1;
    const batched = lazy.layer.rowSprite(near);
    lazy.layer.change([], new Map(), [], 'whenShown', { removed: [near, far], moved: new Map() });
    const quads = () => [...decorChunksOf(lazy.layer).values()].flatMap((chunk) => [...chunk.quads.keys()]);
    expect(quads()).not.toContain(batched);
    lazy.layer.update(EVERYWHERE, 2);
    expect(quads()).toHaveLength(rows.length - 2);
  });
});
