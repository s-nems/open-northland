import { FOG_STATE } from '@open-northland/sim';
import { Container, type Mesh, Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';
import { FRAME_0, FRAME_1, WIDE } from './support.js';

/**
 * A software renderer draws the decor's quads through their corners: each quad's instance record on
 * each of its four vertices, under an index. It must draw what the instances draw, after every change.
 */

useHeadlessShaderContext();

const PAGE = new TextureSource({ width: 32, height: 32 });
const SHADOW_PAGE = new TextureSource({ width: 32, height: 32 });
const CORNERS = 4;
const TRIANGLE_INDICES = [0, 1, 2, 0, 2, 3];
/** An author's tint, 0xRRGGBB. */
const AUTHOR_TINT = 0x60a040;

function decor(x: number, overrides: Partial<MapObjectSprite> = {}): MapObjectSprite {
  return {
    x,
    y: 40,
    source: Texture.WHITE.source,
    frames: [FRAME_0],
    scale: 1,
    decor: true,
    phase: 0,
    ...overrides,
  };
}

const placed: readonly MapObjectSprite[] = [
  decor(0, { lift: 3 }),
  decor(40, { frames: [FRAME_0, FRAME_1], phase: 1 }),
  decor(80, { source: PAGE, brightness: 0.9, shadow: { source: SHADOW_PAGE, frames: [FRAME_1] } }),
  decor(120, { source: PAGE, frames: [FRAME_0, FRAME_1], tint: AUTHOR_TINT }),
];

/** Every decor mesh of `layer`, bodies then shadows, in child order. */
function meshesOf(layer: MapObjectLayer): Mesh[] {
  return [layer.decorContainer, layer.decorShadowContainer].flatMap((lane) =>
    lane.children.flatMap((chunk) => chunk.children as Mesh[]),
  );
}

/** Each mesh's records as the instances draw them, and as the corners draw them, one record a quad. */
function drawnRecords(mesh: Mesh): { quads: number; records: number[][] } {
  const { geometry } = mesh;
  const attribute = geometry.getAttribute('aAnchor');
  const floats = (attribute.stride ?? 0) / Float32Array.BYTES_PER_ELEMENT;
  const data = [...(attribute.buffer.data as Float32Array)];
  const instanced = attribute.instance === true;
  const quads = instanced ? geometry.instanceCount : geometry.indexCount / TRIANGLE_INDICES.length;
  const records = Array.from({ length: quads }, (_, quad) => {
    if (instanced) return data.slice(quad * floats, (quad + 1) * floats);
    const corners = Array.from({ length: CORNERS }, (_, corner) =>
      data.slice((quad * CORNERS + corner) * floats, (quad * CORNERS + corner + 1) * floats),
    );
    for (const corner of corners) expect(corner).toEqual(corners[0]);
    const indices = [...(geometry.indexBuffer?.data ?? [])].slice(
      quad * TRIANGLE_INDICES.length,
      (quad + 1) * TRIANGLE_INDICES.length,
    );
    expect(indices).toEqual(TRIANGLE_INDICES.map((corner) => quad * CORNERS + corner));
    return corners[0] ?? [];
  });
  return { quads, records };
}

function layerOf(quadDraw: 'instanced' | 'corners'): MapObjectLayer {
  const layer = new MapObjectLayer(new Container(), new TextureCache(), quadDraw);
  layer.set(placed);
  return layer;
}

describe('MapObjectLayer decor drawn through quad corners', () => {
  it('draws on every corner the record its instance draws, through moves, removals and fog flags', () => {
    const instanced = layerOf('instanced');
    const corners = layerOf('corners');
    const drawn = () => {
      const [a, b] = [instanced, corners].map((layer) => meshesOf(layer).map(drawnRecords));
      expect(b).toEqual(a);
      expect(b?.length).toBeGreaterThan(0);
    };
    drawn();
    for (const layer of [instanced, corners]) layer.update(WIDE, 1, () => FOG_STATE.EXPLORED, 1);
    drawn();
    const [first, , shaded] = placed;
    if (first === undefined || shaded === undefined) throw new Error('no record');
    for (const layer of [instanced, corners]) {
      layer.move(new Map([[shaded, { ...shaded, lift: 7, brightness: 1.2 }]]));
      layer.remove(first);
      layer.update(WIDE, 2, () => FOG_STATE.VISIBLE, 2);
    }
    drawn();
  });
});
