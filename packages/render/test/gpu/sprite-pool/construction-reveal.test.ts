import type { Texture, TextureSource } from 'pixi.js';
import { Container } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { Camera, Viewport } from '../../../src/data/projection/index.js';
import type { ElevationField } from '../../../src/data/terrain/index.js';
import { LayerBinder } from '../../../src/gpu/sprite-pool/bind-layers.js';
import { type PoolFrame, SpritePool } from '../../../src/gpu/sprite-pool/index.js';
import { damageScaffoldLayers } from '../../../src/gpu/sprite-pool/layers/building.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import type { SpriteAtlas, SpriteSheet } from '../../../src/index.js';
import { entity, lookBinding, snapshotOf } from '../../support/fixtures.js';

/**
 * The stage set and the per-pixel reveal must ride one eased progress value. Selecting which stages draw
 * from the raw sim `built` while revealing their pixels from the lagging eased value drops a scaffold
 * stage a frame before the covering body has risen over it, so the upper building blinks out and grows
 * back on a fast build.
 */

const SIM_ONE = 65536; // the sim's fixed-point ONE - `built` is a 0..ONE fraction (fx.ts)
const FLAT: ElevationField = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
const CAMERA: Camera = { offsetX: 0, offsetY: 0 };
const source = {} as TextureSource;

/** An atlas frame at bob `n`; the fake source is never sampled. */
const frame = (
  n: number,
): [number, { x: number; y: number; width: number; height: number; offsetX: number; offsetY: number }] => [
  n,
  { x: n, y: 0, width: 10, height: 10, offsetX: 0, offsetY: 0 },
];

// A scaffold stage (bob 85) over the lower window and a finished body (bob 70) revealing across [20,100]:
// the overlapping-window shape the real viking houses use, where the scaffold hands off partway up.
const atlas: SpriteAtlas = { width: 100, height: 10, frames: new Map([frame(70), frame(85), frame(90)]) };
const times = { width: 100, height: 10, values: new Uint8Array(100 * 10).fill(1) };
const SCAFFOLD_TO_PCT = 60;
const HOUSE_LOOK = 1;
const NEXT_LOOK = 3;
const NEXT_TIER = 14;
const sheet: SpriteSheet = {
  source,
  atlas: { width: 0, height: 0, frames: new Map() },
  bindings: {
    settler: 1,
    resource: 1,
    building: lookBinding(
      {
        [HOUSE_LOOK]: {
          body: { layer: 'houses', bob: 70 },
          construction: [
            [
              { layer: 'houses', bob: 85, fromPct: 0, toPct: SCAFFOLD_TO_PCT },
              { layer: 'houses', bob: 70, fromPct: 20, toPct: 100 },
            ],
          ],
          // One full-window row for the next tier, as the real data binds it.
          upgrade: { typeId: NEXT_TIER, skins: [[{ layer: 'houses', bob: 90, fromPct: 0, toPct: 100 }]] },
        },
      },
      { default: 70 },
    ),
  },
  families: { houses: { source, atlas, times } },
};

const VIEW_ALL: Viewport = { minX: -1e6, maxX: 1e6, minY: -1e6, maxY: 1e6 };
function poolFrame(snapshot: ReturnType<typeof snapshotOf>): PoolFrame {
  return {
    snapshot,
    viewport: VIEW_ALL,
    tick: 0,
    camera: CAMERA,
    screenW: 800,
    screenH: 600,
    elevation: FLAT,
    alpha: 1,
  };
}
function site(pct: number): ReturnType<typeof entity> {
  return entity(1, 0, 0, {
    Building: { buildingType: 13, look: HOUSE_LOOK, built: Math.round((pct * SIM_ONE) / 100) },
    UnderConstruction: {},
  });
}
/** A site rebuilding to the next tier: the kept old-tier body plus the revealing next-tier overlay. */
function upgradeSite(pct: number): ReturnType<typeof entity> {
  return entity(1, 0, 0, {
    Building: { buildingType: 13, look: HOUSE_LOOK, built: Math.round((pct * SIM_ONE) / 100) },
    UnderConstruction: {},
    Upgrading: { target: NEXT_TIER },
  });
}
function visibleStages(layer: Container): number {
  const container = layer.children[0] as Container | undefined;
  if (container === undefined) return 0;
  // A hidden layer keeps its place in the band at zero alpha.
  return (container.children as { visible: boolean; alpha: number }[]).filter((s) => s.visible && s.alpha > 0)
    .length;
}

describe('damage uses construction back walls without a finished facade', () => {
  const item = {
    ref: 1,
    kind: 'building' as const,
    typeId: 13,
    look: HOUSE_LOOK,
    x: 0,
    y: 0,
    tileX: 0,
    tileY: 0,
    depth: 0,
  };
  it('retains the scaffold, excludes the completed body, and never reveals unbuilt upper storeys', () => {
    const layers = damageScaffoldLayers(sheet, item);
    expect(layers).toHaveLength(1);
    expect(layers[0]?.frame.x).toBe(85);
    expect(layers[0]?.reveal).toBeUndefined();
    expect(damageScaffoldLayers(sheet, { ...item, builtPct: 20 })).toEqual([]);
    expect(damageScaffoldLayers(sheet, { ...item, upgradePct: 20 })).toEqual([]);
    expect(damageScaffoldLayers(undefined, item)).toEqual([]);
  });
});

describe('SpritePool - construction stages track the eased reveal, not the raw sim built', () => {
  it('keeps the scaffold stage drawn when built jumps past its window in one frame', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), sheet, undefined, undefined, undefined);

    // A first sighting initialises the reveal straight to 55%, so both stages draw.
    pool.reconcile(poolFrame(snapshotOf([site(55)])));
    expect(visibleStages(layer)).toBe(2);

    // A one-frame jump past the scaffold's 60% toPct, while the eased reveal still lags near 56%.
    pool.reconcile(poolFrame(snapshotOf([site(75)])));
    expect(visibleStages(layer)).toBe(2);
  });

  it('keeps the scaffold under the revealing body past its own window, and it comes down at completion', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), sheet, undefined, undefined, undefined);
    pool.reconcile(poolFrame(snapshotOf([site(55)])));

    // Held past the scaffold's 60% window: the body (bob 70) is stacked above it and its window runs to
    // 100, so the roof grows over the scaffold instead of the scaffold blinking out.
    for (let f = 0; f < 60; f++) pool.reconcile(poolFrame(snapshotOf([site(75)])));
    expect(visibleStages(layer)).toBe(2);

    // Completion (no UnderConstruction, built >= ONE) snaps to the finished body.
    const done = entity(1, 0, 0, { Building: { buildingType: 13, look: HOUSE_LOOK, built: SIM_ONE } });
    pool.reconcile(poolFrame(snapshotOf([done])));
    expect(visibleStages(layer)).toBe(1);
  });
});

describe('SpritePool - a paused site keeps easing', () => {
  it('binds every frame of an unchanged snapshot while its reveal catches up', () => {
    const pool = new SpritePool(new Container(), new TextureCache(), sheet);
    const bind = vi.spyOn(LayerBinder.prototype, 'bind');
    pool.reconcile(poolFrame(snapshotOf([site(20)])));
    const paused = snapshotOf([site(80)]);
    for (let frame = 0; frame < 3; frame++) pool.reconcile(poolFrame(paused));
    expect(bind).toHaveBeenCalledTimes(4);
    bind.mockRestore();
  });
});

describe('SpritePool - a rising site retains its broad-phase bounds', () => {
  it('stamps the same bounds at 0% as when nearly complete', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), sheet, undefined, undefined, undefined);

    // The bounds stay stable; pixel picking separately rejects unrevealed parts of the frame.
    pool.reconcile(poolFrame(snapshotOf([site(0)])));
    const stamped = pool.boundsOf(1);
    if (stamped === undefined) throw new Error('a drawn site must stamp bounds');
    const atStart = { ...stamped }; // copied: the pool restamps this box in place each frame
    expect(atStart.maxY - atStart.minY).toBeGreaterThan(0);

    // Bounds come from each layer's uncropped frame rect, independent of the reveal.
    for (let f = 0; f < 60; f++) pool.reconcile(poolFrame(snapshotOf([site(90)])));
    expect({ ...pool.boundsOf(1) }).toEqual(atStart);
  });
});

describe('SpritePool - an upgrade site reveals the next tier from its upgradePct, not full-frame', () => {
  it('hides the next-tier overlay at 0% (the fake source is not bakeable, so the crop fallback decides)', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), sheet, undefined, undefined, undefined);

    // An upgrade's progress rides `upgradePct`; builtPct is undefined for an Upgrading building. Missing
    // that, the overlay draws its full frame and the next tier pops in instantly.
    pool.reconcile(poolFrame(snapshotOf([upgradeSite(0)])));
    expect(visibleStages(layer)).toBe(1); // the kept old-tier body alone

    for (let f = 0; f < 60; f++) pool.reconcile(poolFrame(snapshotOf([upgradeSite(90)])));
    expect(visibleStages(layer)).toBe(2); // old body plus the risen next-tier overlay
  });

  it("raises the target's scaffold over the old body, under the next-tier overlay", () => {
    const scaffoldSheet: SpriteSheet = {
      ...sheet,
      bindings: {
        ...sheet.bindings,
        building: lookBinding(
          {
            [HOUSE_LOOK]: {
              body: { layer: 'houses', bob: 70 },
              upgrade: { typeId: NEXT_TIER, skins: [[{ layer: 'houses', bob: 90, fromPct: 0, toPct: 100 }]] },
              upgrades: { [NEXT_TIER]: NEXT_LOOK },
            },
            [NEXT_LOOK]: {
              body: { layer: 'houses', bob: 90 },
              construction: [
                [
                  { layer: 'houses', bob: 85, fromPct: 0, toPct: SCAFFOLD_TO_PCT },
                  { layer: 'houses', bob: 90, fromPct: 20, toPct: 100 },
                ],
              ],
            },
          },
          { default: 70 },
        ),
      },
    };
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), scaffoldSheet, undefined, undefined, undefined);
    const upgrade = entity(1, 0, 0, {
      Building: { buildingType: 13, look: HOUSE_LOOK, built: Math.round((50 * SIM_ONE) / 100) },
      UnderConstruction: {},
      Upgrading: { target: NEXT_TIER },
    });
    for (let f = 0; f < 60; f++) pool.reconcile(poolFrame(snapshotOf([upgrade])));
    // Old body, the target's scaffold, then the next-tier row; the target's own body stage is not doubled.
    // A fixture frame's atlas x is its bob, so the drawn order reads off the textures.
    const container = layer.children[0] as Container;
    const drawn = (container.children as { visible: boolean; alpha: number; texture?: Texture }[])
      .filter((s) => s.visible && s.alpha > 0)
      .map((s) => s.texture?.frame.x);
    expect(drawn).toEqual([70, 85, 90]);
  });
});

describe('SpritePool - a look without upgrade rows rebuilds its next tier over the old body', () => {
  const FRANK_HOUSE = 2;
  const FRANK_NEXT = 4;
  // The frank look carries no upgrade rows, so it rises as its next-tier look's construction stack: a
  // scaffold (bob 86) and the next tier's finished body (bob 71).
  const rebuildSheet: SpriteSheet = {
    ...sheet,
    families: {
      houses: {
        source,
        atlas: { ...atlas, frames: new Map([frame(70), frame(71), frame(86)]) },
        times,
      },
    },
    bindings: {
      ...sheet.bindings,
      building: lookBinding(
        {
          [FRANK_HOUSE]: { body: { layer: 'houses', bob: 70 }, upgrades: { [NEXT_TIER]: FRANK_NEXT } },
          [FRANK_NEXT]: {
            body: { layer: 'houses', bob: 71 },
            construction: [
              [
                { layer: 'houses', bob: 86, fromPct: 0, toPct: 100 },
                { layer: 'houses', bob: 71, fromPct: 0, toPct: 100 },
              ],
            ],
          },
        },
        { default: 70 },
      ),
    },
  };
  function frankUpgrade(pct: number): ReturnType<typeof entity> {
    return entity(1, 0, 0, {
      Building: { buildingType: 13, look: FRANK_HOUSE, built: Math.round((pct * SIM_ONE) / 100) },
      UnderConstruction: {},
      Upgrading: { target: NEXT_TIER },
    });
  }
  function visibleAlphas(layer: Container): number[] {
    const container = layer.children[0] as Container | undefined;
    return ((container?.children ?? []) as { visible: boolean; alpha: number }[])
      .filter((s) => s.visible && s.alpha > 0)
      .map((s) => s.alpha);
  }

  it('draws the scaffold and then the next-tier body over the old body, fading the old body at the end', () => {
    const layer = new Container();
    const pool = new SpritePool(layer, new TextureCache(), rebuildSheet, undefined, undefined, undefined);
    for (let f = 0; f < 60; f++) pool.reconcile(poolFrame(snapshotOf([frankUpgrade(50)])));
    expect(visibleAlphas(layer)).toEqual([1, 1, 1]);

    for (let f = 0; f < 120; f++) pool.reconcile(poolFrame(snapshotOf([frankUpgrade(99)])));
    const [oldBody, scaffold, nextBody] = visibleAlphas(layer);
    expect(scaffold).toBe(1);
    expect(oldBody).toBeLessThan(0.5);
    expect(nextBody).toBe(1);
  });
});
