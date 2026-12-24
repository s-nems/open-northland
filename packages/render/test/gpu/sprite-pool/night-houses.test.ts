import { Container, TextureSource } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LightSiteList } from '../../../src/data/lighting/light-sites.js';
import { bodyLights } from '../../../src/data/lighting/night-openings.js';
import type { ElevationField } from '../../../src/data/terrain/index.js';
import { type PoolFrame, SpritePool } from '../../../src/gpu/sprite-pool/index.js';
import type { SpriteSheet } from '../../../src/gpu/textures/sprite-sheet.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { useOpaquePages } from '../../support/canvas.js';
import { entity, snapshotOf } from '../../support/fixtures.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

const HOUSE_BOB = 5;
const SIZE = 64;
const MAX_HP = 1000;
const FULL_NIGHT = 1;
const VIEW = { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 };
const FLAT: ElevationField = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
const DOOR = bodyLights([{ kind: 'door', outline: [0, -20, 8, -20, 8, -4, 0, -4] }]);

function sheet(): SpriteSheet {
  const atlas = {
    width: SIZE,
    height: SIZE,
    frames: new Map([
      [HOUSE_BOB, { x: 0, y: 0, width: SIZE, height: SIZE, offsetX: -SIZE / 2, offsetY: -SIZE }],
    ]),
  };
  const source = new TextureSource({ width: SIZE, height: SIZE });
  return {
    source,
    atlas,
    bindings: { settler: 0, building: HOUSE_BOB, resource: 0, stockpile: 0 },
    nightLights: (_layer: string | undefined, bob: number) => (bob === HOUSE_BOB ? DOOR : undefined),
  } as unknown as SpriteSheet;
}

/** What a house with `hitpoints` left casts under a night `level`: the strength of each light by kind, and
 *  the opacity of its lit doorway. */
function house(hitpoints: number, level = FULL_NIGHT) {
  const layer = new Container();
  const pool = new SpritePool(layer, new TextureCache(), sheet());
  const snapshot = snapshotOf([entity(1, 0, 0, { Building: {}, Health: { hitpoints, max: MAX_HP } })]);
  const frame: PoolFrame = {
    snapshot,
    viewport: VIEW,
    tick: 0,
    camera: { offsetX: 0, offsetY: 0 },
    screenW: 800,
    screenH: 600,
    elevation: FLAT,
    alpha: 1,
  };
  pool.reconcile(frame);
  const out = new LightSiteList();
  pool.lightNight(level, out);
  const lit = () => layer.children[0]?.children.find((node) => node.constructor === Container);
  return {
    pool,
    casts: Object.fromEntries(out.sites.map(({ kind, strength }) => [kind, strength])),
    doorway: lit()?.children[0]?.alpha,
    shown: () => lit()?.alpha,
  };
}

describe('SpritePool - a house at night', () => {
  beforeEach(() => useOpaquePages());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('lights its doorway, the ground before it and its foot, and nothing by day', () => {
    const night = house(MAX_HP);
    expect(night.casts).toEqual({ building: 1, doorway: 1 });
    expect(night.doorway).toBe(1);
    const day = house(MAX_HP, 0);
    expect(day.casts).toEqual({});
    expect(day.doorway).toBeUndefined();
  });

  it('dims all of its light together as it is damaged, and goes dark before it falls', () => {
    const hurt = house(MAX_HP * 0.7);
    expect(hurt.casts.doorway).toBeGreaterThan(0);
    expect(hurt.casts.doorway).toBeLessThan(1);
    expect(hurt.casts.building).toBe(hurt.casts.doorway);
    expect(hurt.doorway).toBeCloseTo(hurt.casts.doorway ?? 0, 1);
    expect(house(MAX_HP * 0.4).casts).toEqual({});
  });

  it('hides its lit openings from a view drawn by day', () => {
    const { pool, shown } = house(MAX_HP);
    pool.showOpenings(false);
    expect(shown()).toBe(0);
    pool.showOpenings(true);
    expect(shown()).toBe(1);
  });
});
