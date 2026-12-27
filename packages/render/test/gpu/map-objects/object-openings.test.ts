import { FOG_STATE } from '@open-northland/sim';
import { Container, Texture } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LightSiteList } from '../../../src/data/lighting/light-sites.js';
import { bodyLights } from '../../../src/data/lighting/night-openings.js';
import { MapObjectLayer, type MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import { SelectionSprite } from '../../../src/gpu/selection/sprite-effect.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { useOpaquePages } from '../../support/canvas.js';
import { FRAME_0, FULL_NIGHT, WIDE } from './support.js';

const FAR = { minX: 5000, minY: 5000, maxX: 6000, maxY: 6000 };
const hut = (kind: 'door' | 'fire'): MapObjectSprite => ({
  x: 0,
  y: 0,
  source: Texture.WHITE.source,
  frames: [FRAME_0],
  scale: 1,
  decor: false,
  phase: 0,
  light: bodyLights([{ kind, outline: [0, 0, 4, 0, 4, 4, 0, 4] }]),
});

function drawn(object: MapObjectSprite) {
  const spriteLayer = new Container();
  const layer = new MapObjectLayer(spriteLayer, new TextureCache());
  layer.set([object]);
  let tick = 0;
  const frame = (level: number, view = WIDE, fog: number = FOG_STATE.VISIBLE) => {
    layer.update(view, tick++, () => fog);
    layer.lightNight(level, view, new LightSiteList());
    const body = spriteLayer.children.find((node) => node instanceof SelectionSprite);
    const over = spriteLayer.children.find((node) => !(node instanceof SelectionSprite));
    return { body, over };
  };
  return frame;
}

describe('ObjectOpenings', () => {
  beforeEach(() => useOpaquePages());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('stands the picture on its body, lifted and scaled as the body is', () => {
    const { over } = drawn({ ...hut('door'), x: 40, y: 90, lift: 20, scale: 2 })(FULL_NIGHT);
    const [picture] = over?.children ?? [];
    expect([over?.x, over?.y]).toEqual([40, 70]);
    expect([picture?.scale.x, picture?.alpha, picture?.width]).toEqual([2, 1, FRAME_0.width * 2]);
  });

  it('lays the openings of a map house over its body, glows its walls and darkens it at daybreak', () => {
    const frame = drawn(hut('door'));
    const night = frame(FULL_NIGHT);
    expect(night.over?.zIndex).toBeGreaterThan(night.body?.zIndex ?? Number.POSITIVE_INFINITY);
    expect(night.body?.nightLit).toBeGreaterThan(0);
    const day = frame(0);
    expect(day.over).toBeUndefined();
    expect(day.body?.nightLit).toBe(0);
  });

  it('leaves the post of a torch dark, and holds nothing for an object out of view', () => {
    const frame = drawn(hut('fire'));
    expect(frame(FULL_NIGHT).body?.nightLit).toBe(0);
    expect(frame(FULL_NIGHT, FAR)).toEqual({ body: undefined, over: undefined });
  });

  it('darkens a house the viewer only remembers', () => {
    const frame = drawn(hut('door'));
    expect(frame(FULL_NIGHT).over).toBeDefined();
    const remembered = frame(FULL_NIGHT, WIDE, FOG_STATE.EXPLORED);
    expect(remembered.over).toBeUndefined();
    expect(remembered.body?.nightLit).toBe(0);
  });
});
