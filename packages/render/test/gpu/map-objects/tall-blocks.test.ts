import { Container, type Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { MapObjectLayer } from '../../../src/gpu/map-objects/index.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { FRAME_0, WIDE } from './support.js';

describe('tall objects as occlusion ghost occluders', () => {
  it('lists each visible tall object once per update, however many frames ran', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    layer.set([
      { x: 0, y: 0, source: Texture.WHITE.source, frames: [FRAME_0], scale: 1, decor: false, phase: 0 },
    ]);
    for (let tick = 0; tick < 5; tick++)
      layer.update(WIDE, tick, undefined, undefined, tick, undefined, true);
    expect(layer.tallOccluders).toHaveLength(1);
    // Off, the scan reads an empty list.
    layer.update(WIDE, 5, undefined, undefined, 5, undefined, false);
    expect(layer.tallOccluders).toHaveLength(0);
    // Asked for on a frame that changed nothing else, the list fills again.
    layer.update(WIDE, 5, undefined, undefined, 5, undefined, true);
    expect(layer.tallOccluders).toHaveLength(1);
  });

  it("fades the occluder's body and its cast shadow together, and restores both", () => {
    const spriteLayer = new Container();
    const layer = new MapObjectLayer(spriteLayer, new TextureCache());
    layer.set([
      {
        x: 0,
        y: 0,
        source: Texture.WHITE.source,
        frames: [FRAME_0],
        scale: 1,
        decor: false,
        phase: 0,
        shadow: { source: Texture.WHITE.source, frames: [FRAME_0] },
      },
    ]);
    layer.update(WIDE, 0, undefined, undefined, 0, undefined, true);
    const occluder = layer.tallOccluders[0];
    if (occluder === undefined) throw new Error('the tree drew no occluder');
    const sprites = spriteLayer.children as Sprite[];
    expect(sprites.length).toBe(2);
    occluder.setFade?.(0.45);
    expect(sprites.every((s) => s.alpha === 0.45)).toBe(true);
    occluder.setFade?.(undefined);
    expect(sprites.every((s) => s.alpha === 1)).toBe(true);
  });
});
