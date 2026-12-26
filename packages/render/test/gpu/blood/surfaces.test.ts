import { Container, Rectangle, Texture, TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BLOOD_LIFETIME_TICKS, type BloodDrop } from '../../../src/data/effects/blood.js';
import { BloodSurfaceSprite, bloodSurface, surfaceOf } from '../../../src/gpu/blood/surface-sprite.js';
import { BloodSurfaces, MAX_BLOOD_SURFACES } from '../../../src/gpu/blood/surfaces.js';
import * as masks from '../../../src/gpu/sprite-pool/picking/alpha-mask.js';
import { DepthSortedLayer } from '../../../src/gpu/world-renderer/depth-sorted-layer.js';
import { pixelMask } from '../../support/alpha-mask.js';

const drop: BloodDrop = { vx: 4, vy: 0, rise: 20, lift: 0.2, delay: 0.5, flight: 6, size: 1.5 };
const solid = pixelMask(new Uint8Array(64 * 64 * 4).fill(255), 64, 64);
function sprite(root: Container, x = 10, y = -25): BloodSurfaceSprite {
  const texture = new Texture({
    source: new TextureSource({ width: 64, height: 64 }),
    frame: new Rectangle(0, 0, 32, 32),
  });
  const s = root.addChild(new BloodSurfaceSprite(texture));
  s.position.set(x, y);
  bloodSurface(s, 0);
  return s;
}

afterEach(() => vi.restoreAllMocks());

describe('blood meeting scenery', () => {
  it('hits the first solid face along the swept arc and respects transparent holes', () => {
    vi.spyOn(masks, 'alphaMaskOf').mockReturnValue(solid);
    const root = new Container();
    const back = sprite(root, 16);
    const front = sprite(root, 8);
    const surfaces = new BloodSurfaces();
    surfaces.prepare([root], 0);
    const hit = surfaces.trace(drop, 0, 0);
    expect(hit?.surface.sprite).toBe(front);
    expect(hit?.age).toBeGreaterThan(drop.delay);
    expect(hit?.age).toBeLessThan(drop.flight);
    vi.spyOn(masks, 'alphaMaskOf').mockImplementation((source) =>
      source === front.texture.source ? pixelMask(new Uint8Array(64 * 64 * 4), 64, 64) : solid,
    );
    expect(surfaces.trace(drop, 0, 0)?.surface.sprite).toBe(back);
    root.destroy({ children: true });
  });

  it('uses painter order for overlapping faces, including queued depth changes', () => {
    vi.spyOn(masks, 'alphaMaskOf').mockReturnValue(solid);
    const root = new DepthSortedLayer();
    const front = sprite(root);
    front.zIndex = 50;
    const back = sprite(root);
    back.zIndex = 10;
    const surfaces = new BloodSurfaces();
    surfaces.prepare([root], 0);
    expect(surfaces.trace(drop, 0, 0)?.surface.sprite).toBe(front);
    back.zIndex = 70;
    surfaces.prepare([root], 0);
    expect(surfaces.trace(drop, 0, 0)?.surface.sprite).toBe(back);
    root.destroy({ children: true });
  });

  it('ignores shadows, hidden/fogged surfaces and distant silhouettes', () => {
    vi.spyOn(masks, 'alphaMaskOf').mockReturnValue(solid);
    const root = new Container();
    const s = sprite(root);
    const surfaces = new BloodSurfaces();
    for (const [enabled, visible, groundY] of [
      [false, true, 0],
      [true, false, 0],
      [true, true, 200],
    ] as const) {
      bloodSurface(s, groundY, { enabled });
      s.visible = visible;
      surfaces.prepare([root], 0);
      expect(surfaces.trace(drop, 0, 0)).toBeUndefined();
    }
    root.destroy({ children: true });
  });

  it('rebuilds a reused contact proxy when its transform, frame, anchor or footing changes', () => {
    vi.spyOn(masks, 'alphaMaskOf').mockReturnValue(solid);
    const root = new Container();
    const parent = root.addChild(new Container());
    const s = sprite(parent);
    const surfaces = new BloodSurfaces();
    surfaces.prepare([root], 0);
    const first = surfaces.trace(drop, 0, 0);
    expect(first?.surface.sprite).toBe(s);
    surfaces.prepare([root], 0);
    expect(surfaces.trace(drop, 0, 0)).toEqual(first);
    parent.position.set(400, 0);
    surfaces.prepare([root], 0);
    expect(surfaces.trace(drop, 0, 0)).toBeUndefined();
    expect(surfaces.trace(drop, 400, 0)?.surface.sprite).toBe(s);
    parent.position.set(0, 0);
    s.scale.set(2);
    surfaces.prepare([root], 0);
    expect(surfaces.trace(drop, 0, 0)?.radius).toBeLessThan(first?.radius ?? 0);
    bloodSurface(s, 200);
    surfaces.prepare([root], 0);
    expect(surfaces.trace(drop, 0, 0)).toBeUndefined();
    // Every later step must match a walk with no reused proxy, and differ from the step before it.
    const fresh = (): ReturnType<BloodSurfaces['trace']> => {
      const uncached = new BloodSurfaces();
      uncached.prepare([root], 0);
      return uncached.trace(drop, 0, 0);
    };
    s.scale.set(1);
    // A facade's footing and contact band come from its drawn bounds and lift, so a stale proxy shows.
    const step = (change: () => void): ReturnType<BloodSurfaces['trace']> => {
      change();
      surfaces.prepare([root], 0);
      const contact = surfaces.trace(drop, 0, 0);
      expect(contact).toEqual(fresh());
      return contact;
    };
    const facade = step(() => bloodSurface(s, 0, { facade: true }));
    expect(facade).toBeDefined();
    // Lifted, its front footing moves behind the drop's row.
    expect(step(() => bloodSurface(s, 0, { facade: true, lift: 30 }))).toBeUndefined();
    expect(step(() => bloodSurface(s, 0, { facade: true }))).toEqual(facade);
    expect(step(() => s.anchor.set(0, 1))).not.toEqual(facade);
    expect(step(() => s.anchor.set(0, 0))).toEqual(facade);
    const taller = new Texture({ source: s.texture.source, frame: new Rectangle(0, 0, 32, 64) });
    expect(
      step(() => {
        s.texture = taller;
        bloodSurface(s, 0, { facade: true });
      }),
    ).not.toEqual(facade);
    root.destroy({ children: true });
  });

  it('accumulates bounded spots, dries, survives a bone remint and clears immediately', () => {
    const root = new Container();
    const s = sprite(root);
    const surfaces = new BloodSurfaces();
    surfaces.restore(s, 42, 0);
    const surface = bloodSurface(s, 0, { flat: true });
    for (let i = 0; i < 3; i++)
      surfaces.stamp({ surface, x: i * 0.35, y: 0.5, radius: 2, angle: 0, age: 1 }, 10);
    expect([...surface.packed].filter((n) => n > 0)).toHaveLength(4);
    const viewTick = s._didViewChangeTick;
    surfaces.stamp({ surface, x: 0.7, y: 0.5, radius: 4, angle: 0, age: 1 }, 10);
    expect(s._didViewChangeTick).toBeGreaterThan(viewTick);
    surfaces.draw(490);
    expect(Math.floor((surface.packed[3] ?? 0) / 65536)).toBe(16);
    s.destroy();
    const next = sprite(root);
    surfaces.restore(next, 42, 0);
    expect(surfaceOf(next)?.packed).toEqual(surface.packed);
    surfaces.draw(10 + BLOOD_LIFETIME_TICKS);
    expect([...bloodSurface(next, 0).packed]).toEqual(new Array(4).fill(0));
    surfaces.stamp({ surface: bloodSurface(next, 0), x: 0.5, y: 0.5, radius: 4, angle: 0, age: 0 }, 1500);
    surfaces.clear();
    expect([...bloodSurface(next, 0).packed]).toEqual(new Array(4).fill(0));
    root.destroy({ children: true });
  });

  it('evicts old surfaces at the global budget', () => {
    const root = new Container();
    const surfaces = new BloodSurfaces();
    const first = bloodSurface(sprite(root), 0);
    surfaces.stamp({ surface: first, x: 0.5, y: 0.5, radius: 4, angle: 0, age: 0 }, 0);
    for (let i = 0; i < MAX_BLOOD_SURFACES; i++) {
      surfaces.stamp(
        { surface: bloodSurface(sprite(root), 0), x: 0.5, y: 0.5, radius: 4, angle: 0, age: 0 },
        i + 1,
      );
    }
    expect([...first.packed]).toEqual(new Array(4).fill(0));
    root.destroy({ children: true });
  });

  it('rejects the visible face from behind, including elevated ground, but accepts a front strike', () => {
    vi.spyOn(masks, 'alphaMaskOf').mockReturnValue(solid);
    const root = new Container();
    const wall = sprite(root);
    const surfaces = new BloodSurfaces();
    bloodSurface(wall, 19);
    surfaces.prepare([root]);
    expect(surfaces.trace(drop, 0, 0, 0)).toBeUndefined();
    // Same projected overlap, now with the emitter in front of the building's ground row.
    bloodSurface(wall, 0);
    surfaces.prepare([root]);
    expect(surfaces.trace(drop, 0, 0, 0)?.surface.sprite).toBe(wall);
    wall.y -= 40;
    bloodSurface(wall, 0, { lift: 40 });
    surfaces.prepare([root]);
    expect(surfaces.trace(drop, 0, -40, -1)).toBeUndefined();
    expect(surfaces.trace(drop, 0, -40, 0)?.surface.sprite).toBe(wall);
    root.destroy({ children: true });
  });
});
