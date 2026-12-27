import type { NightOpening } from '@open-northland/data';
import { describe, expect, it, vi } from 'vitest';
import { LightSiteList } from '../../../src/data/lighting/light-sites.js';
import { bodyLights } from '../../../src/data/lighting/night-openings.js';
import type { MapObjectSprite } from '../../../src/gpu/map-objects/map-object-sprite.js';
import { ObjectLightIndex } from '../../../src/gpu/map-objects/object-lights.js';
import { FULL_NIGHT } from './support.js';

const BLOCK_PX = 1000;
const object = (x: number, y: number, light?: MapObjectSprite['light']): MapObjectSprite =>
  ({
    x,
    y,
    lift: 10,
    scale: 1,
    frames: [{ x: 0, y: 0, width: 40, height: 100, offsetX: -20, offsetY: -90 }],
    ...(light !== undefined ? { light } : {}),
  }) as unknown as MapObjectSprite;
const opening = (kind: NightOpening['kind'], x: number, y: number, side: number): NightOpening => ({
  kind,
  outline: [x, y, x + side, y, x + side, y + side, x, y + side],
});
const viewport = { minX: 0, minY: 0, maxX: 800, maxY: 600 };
const NO_OPENINGS = { show: () => true };

describe('ObjectLightIndex', () => {
  it('collects the fires within reach of the view, lifted, and forgets removed ones', () => {
    const index = new ObjectLightIndex(BLOCK_PX);
    const near = object(400, 300, 'fire');
    index.add(near);
    index.add(object(500, 300));
    index.add(object(5000, 5000, 'fire'));
    const out = new LightSiteList();
    index.collect(viewport, FULL_NIGHT, out, NO_OPENINGS);
    expect(out.sites.map(({ kind, x, y }) => [kind, x, y])).toEqual([['fire', 400, 290]]);
    index.remove(near);
    out.clear();
    index.collect(viewport, FULL_NIGHT, out, NO_OPENINGS);
    expect(out.sites).toHaveLength(0);
  });

  it('skips a fire on ground the viewer has not explored', () => {
    const index = new ObjectLightIndex(BLOCK_PX);
    index.add(object(400, 300, 'fire'));
    const out = new LightSiteList();
    index.collect(viewport, FULL_NIGHT, out, NO_OPENINGS, () => false);
    expect(out.sites).toHaveLength(0);
  });

  it('lights a torch where its picture draws the flame and on the ground under it', () => {
    const index = new ObjectLightIndex(BLOCK_PX);
    const torch = bodyLights([opening('fire', -4, -86, 12)]);
    index.add(object(400, 300, torch));
    const out = new LightSiteList();
    const show = vi.fn(() => true);
    index.collect(viewport, FULL_NIGHT, out, { show });
    expect(show).toHaveBeenCalledWith(expect.anything(), torch, expect.any(Number), FULL_NIGHT);
    const [flame, ground] = out.sites;
    expect([flame?.kind, flame?.x, flame?.y, flame?.spread]).toEqual(['flame', 402, 210, 6]);
    expect([ground?.kind, ground?.x]).toEqual(['torch', 402]);
    // At most a torch's height under the flame, and never under the body's foot.
    expect(ground?.y).toBe(280);
  });

  it('spills light at the foot of a house instead of under its fire', () => {
    const index = new ObjectLightIndex(BLOCK_PX);
    index.add(object(400, 300, bodyLights([opening('door', 0, -30, 20), opening('fire', 60, -30, 10)])));
    const out = new LightSiteList();
    index.collect(viewport, FULL_NIGHT, out, NO_OPENINGS);
    expect(out.sites.map(({ kind }) => kind)).toEqual(['doorway', 'flame', 'building']);
  });

  it('leaves out the flames a placed fire burns in or the script has yet to stand, and lights them after', () => {
    const LEFT = -60;
    const RIGHT = 60;
    const FLAME_Y = -80;
    const index = new ObjectLightIndex(BLOCK_PX);
    const stand = object(400, 300, bodyLights([LEFT, RIGHT].map((x) => opening('fire', x - 4, FLAME_Y, 8))));
    const fireIn = (x: number) =>
      ({ ...object(400 + x, 300 + FLAME_Y, 'fire'), burns: true }) as MapObjectSprite;
    index.add(stand);
    const own = () => {
      const out = new LightSiteList();
      index.collect(viewport, FULL_NIGHT, out, NO_OPENINGS);
      return out.sites.filter(({ kind }) => kind === 'flame').map(({ x }) => x - 400);
    };
    expect(own()).toEqual([LEFT, RIGHT]);
    const fire = fireIn(LEFT);
    index.add(fire);
    expect(own()).toEqual([RIGHT]);
    index.awaitFlames([{ x: 400 + RIGHT, y: 300 + FLAME_Y }]);
    expect(own()).toEqual([]);
    index.remove(fire);
    expect(own()).toEqual([LEFT]);
  });

  it('casts nothing from an object that shows no light', () => {
    const index = new ObjectLightIndex(BLOCK_PX);
    index.add(object(400, 300, bodyLights([opening('door', 0, -30, 20)])));
    const out = new LightSiteList();
    index.collect(viewport, FULL_NIGHT, out, { show: () => false });
    expect(out.sites).toHaveLength(0);
  });
});
