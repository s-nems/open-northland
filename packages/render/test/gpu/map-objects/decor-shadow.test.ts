import { Container, type Mesh, Texture, TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it } from 'vitest';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { setWorldShadowStyle } from '../../../src/gpu/pixel-art/registry.js';
import { SHADOW_BLUR_PADDING as PAD } from '../../../src/gpu/textures/soft-shadow-cache.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';
import { drawnDecorQuad, FRAME_0, FRAME_1, WIDE } from './support.js';

/**
 * Flat decor draws its silhouette twin as a quad of its own, in a container the renderer mounts under the
 * decor bodies, so a shadow never paints over a neighbouring decor body.
 */

const SHADOW_0: AtlasFrame = { x: 16, y: 0, width: 8, height: 4, offsetX: -2, offsetY: -4 };
/** A silhouette page of its own, sized unlike the body page so a lane mix-up shows in the UVs. */
const SHADOW_PAGE = new TextureSource({ width: 64, height: 32 });
const FLOATS_PER_QUAD = 8;
const COLLAPSED = new Array<number>(FLOATS_PER_QUAD).fill(0);

function decor(x: number, shadowFrames?: readonly (AtlasFrame | undefined)[]): MapObjectSprite {
  return {
    x,
    y: 0,
    source: Texture.WHITE.source,
    frames: shadowFrames !== undefined && shadowFrames.length > 1 ? [FRAME_0, FRAME_1] : [FRAME_0],
    ...(shadowFrames !== undefined ? { shadow: { source: SHADOW_PAGE, frames: shadowFrames } } : {}),
    scale: 1,
    decor: true,
    phase: 0,
  };
}

function shadowMeshes(layer: MapObjectLayer): Mesh[] {
  return layer.decorShadowContainer.children.flatMap((chunk) => chunk.children) as Mesh[];
}

function onlyShadowMesh(layer: MapObjectLayer): Mesh {
  const [mesh] = shadowMeshes(layer);
  if (mesh === undefined) throw new Error('expected one decor shadow mesh');
  return mesh;
}

/** The corners each quad of the only shadow mesh draws now, a collapsed one's as zeros. */
function shadowPositions(layer: MapObjectLayer): number[] {
  const mesh = onlyShadowMesh(layer);
  return Array.from(
    { length: mesh.geometry.instanceCount },
    (_, quad) => drawnDecorQuad(mesh, quad)?.positions ?? COLLAPSED,
  ).flat();
}

useHeadlessShaderContext();
afterEach(() => setWorldShadowStyle(null));

describe('MapObjectLayer cast shadows (flat decor)', () => {
  it('batches nothing for decor without a silhouette', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    layer.set([decor(10)]);

    expect(shadowMeshes(layer)).toHaveLength(0);
  });

  it('collapses the shadow quad on a pose without a silhouette and restores it when the pose returns', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    layer.set([decor(10, [SHADOW_0, undefined])]);
    const mesh = onlyShadowMesh(layer);

    layer.update(WIDE, 1);
    expect(drawnDecorQuad(mesh, 0, 1)).toBeNull();

    layer.update(WIDE, 2);
    expect(drawnDecorQuad(mesh, 0, 2)?.positions.slice(0, 2)).toEqual([8 - PAD, -4 - PAD]);
  });

  it('collapses the shadow quad with its removed object and keeps the sibling', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    const removed = decor(10, [SHADOW_0]);
    layer.set([removed, decor(100, [SHADOW_0])]);

    layer.remove(removed);
    const positions = shadowPositions(layer);
    expect(positions.slice(0, FLOATS_PER_QUAD)).toEqual(COLLAPSED);
    expect(positions[FLOATS_PER_QUAD]).toBe(98 - PAD);
  });

  it("culls a chunk's shadows with its bodies", () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    layer.set([decor(10, [SHADOW_0])]);

    layer.update({ minX: 5000, minY: 5000, maxX: 6000, maxY: 6000 }, 0);
    expect(layer.decorShadowContainer.children[0]?.visible).toBe(false);

    layer.update(WIDE, 0);
    expect(layer.decorShadowContainer.children[0]?.visible).toBe(true);
  });
});
