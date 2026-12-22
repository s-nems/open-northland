import { Container, Graphics, Rectangle, Sprite, Texture, TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readHpFraction } from '../../../src/data/scene/snapshot-readers/index.js';
import { DamageAtlas } from '../../../src/gpu/building-damage/atlas.js';
import { BuildingDamage } from '../../../src/gpu/building-damage/building-damage.js';
import { DamageEffectTextures } from '../../../src/gpu/building-damage/effect-textures.js';
import { DamageEffects } from '../../../src/gpu/building-damage/effects.js';
import {
  damageLevel,
  healthAtDamageLevel,
  MAX_DAMAGE_LEVEL,
} from '../../../src/gpu/building-damage/surface.js';
import * as drawable from '../../../src/gpu/textures/drawable-resource.js';

const W = 96,
  H = 100;

/** Synthetic gable, warm roof and grey walls, surrounded by transparent pixels. */
function housePixels(): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(W * H * 4);
  for (let y = 4; y < H - 8; y++)
    for (let x = 8; x < W - 8; x++) {
      if (y < 45 && Math.abs(x - W / 2) > (y - 3) * 1.1) continue;
      pixels.set(y < 50 ? [165 + (x % 7), 110, 59, 255] : [131, 131 + (y % 7), 129, 255], (y * W + x) * 4);
    }
  return pixels;
}

function mockCanvas() {
  const reads = vi.fn((x: number, y: number, w: number, h: number) => {
    void x;
    void y;
    return { data: w === W && h === H ? housePixels() : new Uint8ClampedArray(w * h * 4) };
  });
  vi.spyOn(drawable, 'isDrawableResource').mockReturnValue(true);
  vi.spyOn(drawable, 'readable2dContext').mockImplementation(
    (width, height) =>
      ({
        canvas: { width, height },
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        getImageData: reads,
        putImageData: vi.fn(),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      }) as unknown as CanvasRenderingContext2D,
  );
  return reads;
}

function subject() {
  const texture = new Texture({
    source: new TextureSource({ width: W, height: H }),
    frame: new Rectangle(0, 0, W, H),
  });
  const body = new Sprite(texture);
  const container = new Container();
  container.addChild(body);
  return { container, damageBodies: [body], body, texture };
}

afterEach(() => vi.restoreAllMocks());

describe('structural damage surfaces', () => {
  it('reads the health share back from a damage level, which the editor states the fire thresholds by', () => {
    for (const level of [0, 0.5, 2.2, 3.4, 3.6, 5.9, MAX_DAMAGE_LEVEL])
      expect(damageLevel(healthAtDamageLevel(level))).toBeCloseTo(level, 9);
  });
});

describe('health relative to construction', () => {
  const state = (hp: number, built: number, upgrading = false) => ({
    Health: { hitpoints: hp, max: 1000 },
    Building: { built },
    ...(upgrading ? { Upgrading: {} } : {}),
  });
  it('distinguishes siege damage from unfinished work, including the first foundation point', () => {
    expect(readHpFraction(state(500, 32768))).toBeUndefined();
    expect(readHpFraction(state(250, 32768))).toBe(0.5);
    expect(readHpFraction(state(1, 0))).toBeUndefined();
    expect(readHpFraction(state(750, 65536))).toBe(0.75);
    expect(readHpFraction(state(1000, 1000, true))).toBeUndefined();
    expect(readHpFraction(state(500, 1000, true))).toBe(0.5);
    expect(readHpFraction({ Health: { hitpoints: 1, max: Infinity } })).toBeUndefined();
    expect(readHpFraction({})).toBeUndefined();
  });
});

describe('visible damage ownership', () => {
  it('keeps disabled effects smoke-only and creates detailed art only when enabled', () => {
    mockCanvas();
    const damage = new BuildingDamage(),
      house = subject();
    const draw = (detailed: boolean) =>
      damage.draw([{ ref: 7, hpFrac: 0.1 }], () => house, 10, undefined, detailed, true, 1);
    draw(false);
    const smoke = house.container.children[1];
    expect(smoke?.children).toHaveLength(3);
    expect(
      smoke?.children.every((child) => child instanceof Sprite && child.texture.source.width === 256),
    ).toBe(true);
    draw(true);
    expect(smoke?.destroyed).toBe(true);
    const detailed = house.container.children[1];
    expect(detailed?.children.filter((child) => child instanceof Graphics)).toHaveLength(9);
    draw(false);
    expect(detailed?.destroyed).toBe(true);
    expect(house.container.children[1]?.children).toHaveLength(3);
    damage.destroy();
  });

  it('destroys owned fragment contexts while preserving shared effect textures', () => {
    mockCanvas();
    const art = new DamageEffectTextures();
    const effects = new DamageEffects(art, 7);
    const contexts = effects.container.children
      .filter((child): child is Graphics => child instanceof Graphics)
      .map((child) => child.context);
    expect(contexts).toHaveLength(9);
    effects.destroy();
    expect(contexts.every((context) => context.destroyed)).toBe(true);
    expect(art.flames.every((texture) => !texture.destroyed && !texture.source.destroyed)).toBe(true);
    art.destroy();
  });

  it('retains one bake through ordinary rebinds and releases it on repair, cull and a live option flip', () => {
    const reads = mockCanvas();
    const damage = new BuildingDamage();
    const house = subject();
    const draw = (hp: number, detailed = true) =>
      damage.draw([{ ref: 7, hpFrac: hp }], () => house, 10, undefined, detailed, true, 1);
    draw(0.1);
    const baked = house.body.texture;
    expect(baked).not.toBe(house.texture);
    const count = reads.mock.calls.length;
    house.body.texture = house.texture; // The ordinary binder visits the same source frame.
    draw(0.1);
    expect(house.body.texture).toBe(baked);
    expect(reads).toHaveBeenCalledTimes(count);
    draw(0.1, false);
    expect(house.body.texture).toBe(house.texture);
    expect(baked.destroyed).toBe(true);
    draw(0.1);
    expect(house.body.texture).not.toBe(house.texture);
    draw(1);
    expect(house.body.texture).toBe(house.texture);
    expect(house.container.children).toEqual([house.body]);
    draw(0.2);
    damage.draw([], () => undefined, 11, undefined, true, true, 1);
    expect(house.body.texture).toBe(house.texture);
    expect(house.container.children).toEqual([house.body]);
    damage.destroy();
  });

  it('keeps the scarred frames of a turning vehicle instead of baking each again', () => {
    const reads = mockCanvas();
    const damage = new BuildingDamage();
    const cart = subject();
    const turned = new Texture({
      source: new TextureSource({ width: W, height: H }),
      frame: new Rectangle(0, 0, W, H),
    });
    const draw = () =>
      damage.draw([{ ref: 7, hpFrac: 0.1, vehicle: true }], () => cart, 10, undefined, true, true, 1);
    draw();
    const ahead = cart.body.texture;
    expect(ahead).not.toBe(cart.texture);
    cart.body.texture = turned; // The binder shows another facing.
    draw();
    const aside = cart.body.texture;
    expect(aside).not.toBe(turned);
    expect(ahead.destroyed).toBe(false);
    const count = reads.mock.calls.length;
    cart.body.texture = cart.texture; // And the first one again.
    draw();
    expect(cart.body.texture).toBe(ahead);
    expect(reads).toHaveBeenCalledTimes(count);
    damage.draw([], () => undefined, 11, undefined, true, true, 1);
    expect(ahead.destroyed).toBe(true);
    expect(aside.destroyed).toBe(true);
    damage.destroy();
  });

  it('moves the last damaged pixels into a collapse lease instead of flashing pristine art', () => {
    mockCanvas();
    const damage = new BuildingDamage(),
      house = subject();
    damage.draw([{ ref: 12, hpFrac: 0.1 }], () => house, 4, undefined, true, true, 1);
    const damaged = house.body.texture;
    const fallen = damage.capture(12);
    expect(fallen).toHaveLength(1);
    expect(fallen?.[0]?.texture).toBe(damaged);
    expect(damaged.destroyed).toBe(false);
    expect(house.body.texture).toBe(house.texture);
    fallen?.[0]?.release();
    expect(damaged.destroyed).toBe(true);
    damage.destroy();
  });

  it('keeps remembered scars without emitting fire or smoke under fog', () => {
    mockCanvas();
    const damage = new BuildingDamage(),
      house = subject();
    damage.draw([{ ref: 7, hpFrac: 0.1, ghost: true }], () => house, 4, undefined, true, true, 1);
    expect(house.body.texture).not.toBe(house.texture);
    expect(house.container.children[1]?.visible).toBe(false);
    damage.draw([{ ref: 7, hpFrac: 0.1 }], () => house, 5, undefined, true, true, 1);
    expect(house.container.children[1]?.visible).toBe(true);
    damage.destroy();
  });

  it('reuses atlas space after scrolling through many settlements', () => {
    mockCanvas();
    const damage = new BuildingDamage(),
      house = subject();
    let first: TextureSource | undefined;
    for (let i = 0; i < 40; i++) {
      damage.draw([{ ref: i, hpFrac: 0.1 }], () => house, i, undefined, true, true, 1);
      first ??= house.body.texture.source;
      expect(house.body.texture.source).toBe(first);
      damage.draw([], () => undefined, i, undefined, true, true, 1);
    }
    damage.destroy();
  });
});

describe('damage atlas budget', () => {
  it('refuses excess live allocations and can reuse a released slot without changing another texture', () => {
    mockCanvas();
    const atlas = new DamageAtlas();
    const tiles = Array.from({ length: 16 }, () => atlas.allocate(500, 500, Texture.WHITE));
    expect(tiles.every((t) => t !== null)).toBe(true);
    expect(atlas.allocate(500, 500, Texture.WHITE)).toBeNull();
    const released = tiles[0];
    if (released === null || released === undefined) throw new Error('missing first tile');
    atlas.release(released);
    const replacement = atlas.allocate(500, 500, Texture.WHITE);
    expect(replacement?.texture.source).toBe(released.page.source);
    expect(tiles[1]?.texture.destroyed).toBe(false);
    if (replacement !== null) atlas.release(replacement);
    for (const tile of tiles.slice(1)) if (tile !== null) atlas.release(tile);
    atlas.destroy();
  });
});
