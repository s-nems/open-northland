import { FOG_STATE } from '@open-northland/sim';
import { Container, Mesh, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { Viewport } from '../../../src/data/projection/index.js';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';
import { drawnDecorQuad, FRAME_0, FRAME_1 } from './support.js';

const FRAME_2: AtlasFrame = { ...FRAME_0, x: 16 };
const LOOP = [FRAME_0, FRAME_1, FRAME_2];
const SOURCE = Texture.WHITE.source;

/** A three-frame decor loop: the frame on screen at tick `t` is `LOOP[t % 3]`. */
const animated = (x: number, y: number): MapObjectSprite => ({
  x,
  y,
  decor: true,
  source: SOURCE,
  frames: LOOP,
  scale: 1,
  phase: 0,
});

/** A small view framing one anchor. */
const around = (x: number, y: number): Viewport => ({
  minX: x - 50,
  minY: y - 50,
  maxX: x + 50,
  maxY: y + 50,
});

/** Two objects in one chunk but far enough apart that one view frames only one of them, and a third
 *  across the map in a chunk of its own. */
const NEAR = animated(0, 0);
const SAME_CHUNK = animated(1000, 0);
const ACROSS = animated(20000, 10000);

function chunkMesh(layer: MapObjectLayer, chunk: number): Mesh {
  const mesh = layer.decorContainer.children[chunk]?.children[0];
  if (!(mesh instanceof Mesh)) throw new Error(`expected a batch mesh in decor chunk ${chunk}`);
  return mesh;
}

/** The loop frame a quad shows at `tick` with the fog on, read back off its first UV. */
function shownFrame(layer: MapObjectLayer, chunk: number, quad: number, tick: number): number {
  const u0 = drawnDecorQuad(chunkMesh(layer, chunk), quad, tick, true)?.uvs[0] ?? Number.NaN;
  return LOOP.findIndex((frame) => frame.x === u0 * SOURCE.width);
}

/** Fog over every cell: explored, not watched. */
const unwatched = (): number => FOG_STATE.EXPLORED;
const FOG_EPOCH = 1;

useHeadlessShaderContext();
describe('animated decor follows the view, not the chunk', () => {
  it('flags only the quads in view on a fog change and catches up the ones a pan or a jump brings in', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    layer.set([NEAR, SAME_CHUNK, ACROSS]);
    const [home, away] = [0, 1];
    const chunkVisible = (chunk: number) => layer.decorContainer.children[chunk]?.visible;

    layer.update(around(NEAR.x, NEAR.y), 1, unwatched, FOG_EPOCH);
    expect([chunkVisible(home), chunkVisible(away)]).toEqual([true, false]);
    expect(shownFrame(layer, home, 0, 1)).toBe(0);
    expect(shownFrame(layer, home, 1, 1)).toBe(1); // same chunk, out of view: not flagged yet
    expect(shownFrame(layer, away, 0, 1)).toBe(1);

    // A pan under the same fog, as while paused.
    layer.update(around(SAME_CHUNK.x, SAME_CHUNK.y), 1, unwatched, FOG_EPOCH);
    expect(shownFrame(layer, home, 1, 1)).toBe(0);

    layer.update(around(ACROSS.x, ACROSS.y), 2, unwatched, FOG_EPOCH);
    expect([chunkVisible(home), chunkVisible(away)]).toEqual([false, true]);
    expect(shownFrame(layer, away, 0, 2)).toBe(0);
    layer.destroy();
  });

  it('culls a chunk by the frames its objects reach at their own scale, frames shared at another', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    const scale = 4;
    const grown = { ...ACROSS, scale };
    layer.set([NEAR, grown]);
    // Past the reach of the frames at scale 1, within their reach at `scale`.
    const reach = FRAME_0.width * scale;
    const past = { minX: ACROSS.x + reach - 1, minY: ACROSS.y, maxX: ACROSS.x + reach, maxY: ACROSS.y + 1 };
    layer.update(past, 0);
    expect(layer.decorContainer.children.map((chunk) => chunk.visible)).toEqual([false, true]);
    layer.destroy();
  });

  it('hides the shown chunks a framed pass misses and shows them again, leaving a culled one hidden', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    layer.set([NEAR, SAME_CHUNK, ACROSS]);
    const [home, away] = [0, 1];
    const shown = () => [home, away].map((chunk) => layer.decorContainer.children[chunk]?.visible);
    const everything: Viewport = { minX: -1000, minY: -1000, maxX: 30000, maxY: 20000 };
    layer.update(everything, 1);
    expect(shown()).toEqual([true, true]);
    layer.hideDecorOutside(around(NEAR.x, NEAR.y));
    expect(shown()).toEqual([true, false]);
    layer.showDecor();
    expect(shown()).toEqual([true, true]);
    // A chunk the main cull hid is not the pass's to show.
    layer.update(around(ACROSS.x, ACROSS.y), 2);
    expect(shown()).toEqual([false, true]);
    layer.hideDecorOutside(around(NEAR.x, NEAR.y));
    layer.showDecor();
    expect(shown()).toEqual([false, true]);
  });
});
