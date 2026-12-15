import { Container, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';
import { decorPositions, FRAME_0, FRAME_1, WIDE } from './support.js';

function decorObject(x: number, frames: readonly AtlasFrame[]): MapObjectSprite {
  return { x, y: 0, source: Texture.WHITE.source, frames, scale: 1, decor: true, phase: 0 };
}

function tallObject(x: number): MapObjectSprite {
  return {
    x,
    y: 0,
    source: Texture.WHITE.source,
    frames: [FRAME_0],
    scale: 1,
    decor: false,
    phase: 0,
  };
}

useHeadlessShaderContext();
describe('MapObjectLayer.remove (the handover seam)', () => {
  it('zeroes a STILL decor quad in place and leaves its batch siblings intact', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    const removed = decorObject(0, [FRAME_0]);
    const kept = decorObject(100, [FRAME_0]);
    layer.set([removed, kept]);
    layer.remove(removed);
    const positions = decorPositions(layer);
    // Quad 0 (the removed object) degenerate; quad 1 (the kept sibling) untouched.
    expect([...positions.slice(0, 8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(positions[8]).toBe(100); // kept quad's x0 - still where writeObjectQuad put it
  });

  it('keeps an ANIMATED decor quad zeroed across play-head rewrites', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    const removed = decorObject(0, [FRAME_0, FRAME_1]); // 2 frames → an animated batch member
    const kept = decorObject(100, [FRAME_0, FRAME_1]);
    layer.set([removed, kept]);
    layer.remove(removed);
    // Advance the animation clock twice - the rewrite loop must skip the removed (nulled) slot.
    layer.update(WIDE, 1);
    layer.update(WIDE, 2);
    const positions = decorPositions(layer);
    expect([...positions.slice(0, 8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]); // never restored
    expect(positions[8]).toBe(100 + FRAME_0.offsetX); // the kept quad keeps being rewritten normally
  });

  it('detaches a TALL object sprite and never re-mints it on later updates', () => {
    const spriteLayer = new Container();
    const layer = new MapObjectLayer(spriteLayer, new TextureCache());
    const removed = tallObject(0);
    const kept = tallObject(50);
    layer.set([removed, kept]);
    layer.update(WIDE, 0); // both visible → both minted + attached
    expect(spriteLayer.children).toHaveLength(2);
    layer.remove(removed);
    expect(spriteLayer.children).toHaveLength(1);
    layer.update(WIDE, 1); // the removed member is gone from its block - nothing re-attaches it
    expect(spriteLayer.children).toHaveLength(1);
  });
});

describe('MapObjectLayer.change', () => {
  it('leaves the decor its removals, moves and additions one by one leave', () => {
    const gone = decorObject(0, [FRAME_0]);
    const kept = decorObject(100, [FRAME_0]);
    const moved = decorObject(200, [FRAME_0]);
    const lifted = { ...moved, lift: 3 };
    const fresh = decorObject(300, [FRAME_0]);
    const byChange = new MapObjectLayer(new Container(), new TextureCache());
    const oneByOne = new MapObjectLayer(new Container(), new TextureCache());
    byChange.set([gone, kept, moved]);
    oneByOne.set([gone, kept, moved]);

    byChange.change([gone], new Map([[moved, lifted]]), [fresh]);
    oneByOne.remove(gone);
    oneByOne.move(new Map([[moved, lifted]]));
    oneByOne.add([fresh]);
    expect([...decorPositions(byChange)]).toEqual([...decorPositions(oneByOne)]);
  });

  it('zeroes a removed quad in place where nothing batches its block anew', () => {
    const layer = new MapObjectLayer(new Container(), new TextureCache());
    const removed = decorObject(0, [FRAME_0]);
    const kept = decorObject(100, [FRAME_0]);
    layer.set([removed, kept]);
    layer.change([removed], new Map(), []);
    const positions = decorPositions(layer);
    expect([...positions.slice(0, 8)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(positions[8]).toBe(100);
  });
});
