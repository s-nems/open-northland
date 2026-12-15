import { Container, type Sprite, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { Viewport } from '../../../src/data/projection/index.js';
import { BloodSurfaceSprite } from '../../../src/gpu/blood/surface-sprite.js';
import { FOOT_OVERLAY_STRIPS, type GroundFootPart } from '../../../src/gpu/ground-foot/index.js';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { FRAME_0, tallSprites, WIDE } from './support.js';

describe('grounded tall objects', () => {
  it('draws each overlay strip the cache bakes, the shade under the body and the cover over it', () => {
    const textures = new TextureCache();
    const body = new Texture();
    const shades = [new Texture(), new Texture()];
    const covers = [new Texture()];
    vi.spyOn(textures, 'groundedPart').mockImplementation((part: GroundFootPart, ...rest) => {
      const strip = rest[6] ?? 0;
      return part === 'body' ? body : ((part === 'shade' ? shades : covers)[strip] ?? null);
    });
    const spriteLayer = new Container();
    const layer = new MapObjectLayer(spriteLayer, textures);
    layer.set([
      {
        x: 0,
        y: 0,
        source: Texture.WHITE.source,
        frames: [FRAME_0],
        scale: 1,
        decor: false,
        phase: 0,
        grounded: true,
      },
    ]);
    layer.update(WIDE, 0);

    const sprites = spriteLayer.children as Sprite[];
    expect(sprites).toHaveLength(1 + 2 * FOOT_OVERLAY_STRIPS);
    const drawn = sprites.filter((s) => s.visible);
    const bodySprite = drawn.find((s) => s.texture === body);
    const depth = bodySprite?.zIndex ?? Number.NaN;
    expect(drawn.filter((s) => shades.includes(s.texture)).every((s) => s.zIndex < depth)).toBe(true);
    expect(drawn.filter((s) => covers.includes(s.texture)).every((s) => s.zIndex > depth)).toBe(true);
    expect(drawn.map((s) => s.texture)).toHaveLength(1 + shades.length + covers.length);
  });
});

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

describe('tall objects held past the sides of the view', () => {
  const tree = (x: number, y: number) => ({
    x,
    y,
    source: Texture.WHITE.source,
    frames: [FRAME_0],
    scale: 1,
    decor: false,
    phase: 0,
  });
  const sideways = (dx: number) => ({ ...WIDE, minX: WIDE.minX + dx, maxX: WIDE.maxX + dx });
  const SLACK = 300;
  /** More updates than a view stands still before the held members go. */
  const STILL_FRAMES = 60;

  it('stay attached until the view travels the slack sideways, and never past its top or bottom', () => {
    const sprites = new Container();
    const layer = new MapObjectLayer(sprites, new TextureCache());
    const right = tree(WIDE.maxX + SLACK / 2, 0);
    const below = tree(0, WIDE.maxY + SLACK / 2);
    layer.set([tree(0, 0), right, below]);
    layer.setHoldSlack(SLACK);
    layer.update(WIDE, 0);
    expect(sprites.children).toHaveLength(2);
    const held = [...sprites.children];
    // Inside the held box: nothing attaches or detaches, though `right` is now well past the view.
    layer.update(sideways(-SLACK + 1), 0);
    expect(sprites.children).toEqual(held);
    // Past it, the box follows the view and lets `right` go.
    layer.update(sideways(-SLACK - 1), 0);
    expect(sprites.children).toHaveLength(1);
    layer.destroy();
  });

  it('let the held members go once the view stands still a while', () => {
    const sprites = new Container();
    const layer = new MapObjectLayer(sprites, new TextureCache());
    layer.set([tree(0, 0), tree(WIDE.maxX + SLACK / 2, 0)]);
    layer.setHoldSlack(SLACK);
    layer.update(sideways(1), 0);
    layer.update(WIDE, 0);
    // A frame or two without a move, as a drag pan leaves, keeps them.
    layer.update(WIDE, 0);
    expect(sprites.children).toHaveLength(2);
    for (let frame = 0; frame < STILL_FRAMES; frame++) layer.update(WIDE, 0);
    expect(sprites.children).toHaveLength(1);
    layer.destroy();
  });

  it('attach exactly the members in the view without slack', () => {
    const sprites = new Container();
    const layer = new MapObjectLayer(sprites, new TextureCache());
    layer.set([tree(0, 0), tree(WIDE.maxX + SLACK / 2, 0)]);
    layer.setHoldSlack(SLACK);
    layer.update(WIDE, 0);
    expect(sprites.children).toHaveLength(2);
    layer.setHoldSlack(0);
    layer.update(sideways(-1), 0);
    expect(sprites.children).toHaveLength(1);
    layer.destroy();
  });
});

describe('tall members off the view', () => {
  const FAR = 5000;
  const tree = (x: number, overrides: Partial<MapObjectSprite> = {}): MapObjectSprite => ({
    x,
    y: 0,
    source: Texture.WHITE.source,
    frames: [FRAME_0],
    scale: 1,
    decor: false,
    phase: 0,
    shadow: { source: Texture.WHITE.source, frames: [FRAME_0] },
    ...overrides,
  });
  const at = (x: number): Viewport => ({ minX: x - 100, minY: -100, maxX: x + 100, maxY: 100 });

  it('hand their sprites to the members a later view shows, each drawn as its own', () => {
    const sprites = new Container();
    const layer = new MapObjectLayer(sprites, new TextureCache());
    layer.set([tree(0), tree(FAR, { tint: 0x605040, lift: 3 })]);
    layer.update(at(0), 0);
    const near = [...sprites.children];
    layer.update(at(FAR), 0);
    expect(near).toHaveLength(2);
    for (const sprite of near) expect(sprites.children).toContain(sprite);
    const freshSprites = new Container();
    const fresh = new MapObjectLayer(freshSprites, new TextureCache());
    fresh.set([tree(FAR, { tint: 0x605040, lift: 3 })]);
    fresh.update(at(FAR), 0);
    expect(tallSprites(sprites)).toEqual(tallSprites(freshSprites));
    layer.destroy();
  });

  it('keep the stain on a body that leaves the view and carry it again when shown', () => {
    const sprites = new Container();
    const layer = new MapObjectLayer(sprites, new TextureCache());
    layer.set([tree(0), tree(FAR)]);
    layer.update(at(0), 0);
    const body = sprites.children.find((child) => child instanceof BloodSurfaceSprite);
    if (!(body instanceof BloodSurfaceSprite) || body.bloodSurface === undefined)
      throw new Error('expected a body');
    const stain = body.bloodSurface;
    stain.packed[0] = 1;
    layer.update(at(FAR), 0);
    // The other tree took the sprite, without the stain.
    expect(body.bloodSurface).not.toBe(stain);
    layer.update(at(0), 0);
    const again = sprites.children.find((child) => child instanceof BloodSurfaceSprite);
    expect(again instanceof BloodSurfaceSprite ? again.bloodSurface : undefined).toBe(stain);
    layer.destroy();
  });
});
