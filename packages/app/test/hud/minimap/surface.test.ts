import { GOOD_WOOD } from '@open-northland/content/catalog/ids/index';
import { diag } from '@open-northland/platform/log';
import type { MinimapObjects, SceneTerrain } from '@open-northland/render';
import type { MinimapGroundMode } from '@open-northland/render/data';
import { positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import {
  createCachedMinimapBake,
  createInlineMinimapBaker,
  type MinimapBakeObjects,
  type MinimapBakerFactory,
  type MinimapGroundPicture,
  minimapBakeScene,
} from '@open-northland/world-view/minimap/bake';
import {
  createSeenStandingObjects,
  minimapFeatureOfGoodTypes,
} from '@open-northland/world-view/minimap/live-objects';
import { BufferImageSource, Container, Sprite } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import { createMinimapSurface, OBJECT_REBAKE_INTERVAL_MS } from '../../../src/hud/minimap/surface.js';

const SIZE = 4;
const TERRAIN: SceneTerrain = {
  width: SIZE,
  height: SIZE,
  typeIds: Array.from({ length: SIZE * SIZE }, () => 0),
};
const MEADOW = 0x426f32;
const MAP = { x: 0, y: 0, w: 52, h: 42 };
const FEATURES = minimapFeatureOfGoodTypes([{ id: 'wood', typeId: GOOD_WOOD }]);

function tree(id: number, hx: number, hy: number): Ent {
  return {
    id,
    components: {
      Resource: { goodType: GOOD_WOOD, remaining: 1, harvestAtomic: 0 },
      Position: positionOfNode(hx, hy),
    },
  };
}

function standingObjects(snapshot: WorldSnapshot): MinimapObjects {
  const seen = createSeenStandingObjects(FEATURES);
  seen.refresh(snapshot, null);
  return seen.objects();
}

function expectedRaster(objects: MinimapObjects, mode: MinimapGroundMode = 'natural'): Uint8Array {
  return createCachedMinimapBake(minimapBakeScene(TERRAIN, () => MEADOW)).bake(MAP.w, MAP.h, mode, {
    objects,
  }).rgba;
}

/** Let the baker's answer land. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function groundOf(host: Container): Sprite {
  const ground = host.children[0];
  if (!(ground instanceof Sprite)) throw new Error('missing ground');
  return ground;
}

function pixelsOf(ground: Sprite): Uint8Array {
  const source = ground.texture.source;
  if (!(source instanceof BufferImageSource)) throw new Error('missing pixel source');
  return source.resource as Uint8Array;
}

interface DeferredBake {
  readonly width: number;
  readonly height: number;
  readonly mode: MinimapGroundMode;
  readonly objects: MinimapBakeObjects | undefined;
  resolve(rgba: Uint8Array): void;
  reject(err: Error): void;
}

/** A baker whose bakes settle only when the test says so. */
function deferredBaker(): {
  readonly factory: MinimapBakerFactory;
  readonly calls: DeferredBake[];
  disposed: boolean;
} {
  const out = {
    calls: [] as DeferredBake[],
    disposed: false,
    factory: (() => ({
      bake: (width, height, mode, objects) =>
        new Promise<MinimapGroundPicture>((resolve, reject) =>
          out.calls.push({ width, height, mode, objects, resolve: (rgba) => resolve({ rgba }), reject }),
        ),
      dispose: () => {
        out.disposed = true;
      },
    })) as MinimapBakerFactory,
  };
  return out;
}

function surfaceOn(
  host: Container,
  baker: MinimapBakerFactory,
  resolution: () => number = () => 1,
  groundMode: () => MinimapGroundMode = () => 'natural',
) {
  let now = 0;
  const surface = createMinimapSurface({
    container: host,
    terrain: TERRAIN,
    map: MAP,
    colourOf: () => MEADOW,
    featureOfGoodType: FEATURES,
    resolution,
    shownWidth: () => MAP.w,
    baker,
    groundMode,
    now: () => now,
  });
  return {
    surface,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('minimap ground surface', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('bakes once inline after a failed bake, then stops', async () => {
    const warn = vi.spyOn(diag, 'warn').mockImplementation(() => {});
    const host = new Container();
    const baker = deferredBaker();
    let resolution = 1;
    const { surface, advance } = surfaceOn(host, baker.factory, () => resolution);
    const snapshot = snapshotOf([tree(1, 2, 2)]);
    surface.sync(snapshot, null);
    baker.calls[0]?.reject(new Error('worker gone'));
    await settle();
    const ground = groundOf(host);
    expect(ground.visible).toBe(true);
    expect(pixelsOf(ground)).toEqual(expectedRaster(standingObjects(snapshot)));
    expect(warn).toHaveBeenCalledTimes(1);
    const fallback = ground.texture;

    resolution = 2;
    surface.sync(snapshot, null);
    advance(OBJECT_REBAKE_INTERVAL_MS);
    surface.sync(snapshotOf([]), null);
    await settle();
    expect(baker.calls).toHaveLength(1);
    expect(ground.texture).toBe(fallback);
    surface.dispose();
    host.destroy();
  });

  it('lands no texture from a bake that settles after dispose', async () => {
    const warn = vi.spyOn(diag, 'warn').mockImplementation(() => {});
    const host = new Container();
    const baker = deferredBaker();
    const { surface } = surfaceOn(host, baker.factory);
    surface.sync(snapshotOf([tree(1, 2, 2)]), null);
    const ground = groundOf(host);
    surface.dispose();
    expect(baker.disposed).toBe(true);
    baker.calls[0]?.resolve(new Uint8Array(MAP.w * MAP.h * 4));
    await settle();
    expect(ground.visible).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    host.destroy();
  });

  it('redraws a felled forest at most once per rebake interval', async () => {
    const host = new Container();
    let now = 0;
    const surface = createMinimapSurface({
      container: host,
      terrain: TERRAIN,
      map: MAP,
      colourOf: () => MEADOW,
      featureOfGoodType: FEATURES,
      resolution: () => 1,
      shownWidth: () => MAP.w,
      baker: createInlineMinimapBaker,
      groundMode: () => 'natural',
      now: () => now,
    });
    const ground = groundOf(host);
    // Separate snapshots build their own indexes, so the counts stand in for a mirror's growing revision.
    const standing = snapshotOf([tree(1, 2, 2), tree(2, 4, 4)]);
    surface.sync(standing, null);
    await settle();
    const texture = ground.texture;
    const felled = snapshotOf([tree(1, 2, 2)]);
    now = OBJECT_REBAKE_INTERVAL_MS - 1;
    surface.sync(felled, null);
    await settle();
    expect(pixelsOf(ground)).toEqual(expectedRaster(standingObjects(standing)));
    now = OBJECT_REBAKE_INTERVAL_MS;
    surface.sync(felled, null);
    await settle();
    expect(pixelsOf(ground)).toEqual(expectedRaster(standingObjects(felled)));
    // The same size lands in the texture the GPU already holds.
    expect(ground.texture).toBe(texture);
    expect(texture.destroyed).toBe(false);
    surface.dispose();
    host.destroy();
  });

  it('rebakes at once at the baked size when the ground mode changes, holding the old picture', async () => {
    const host = new Container();
    const baker = deferredBaker();
    let mode: MinimapGroundMode = 'natural';
    let resolution = 1;
    const { surface } = surfaceOn(
      host,
      baker.factory,
      () => resolution,
      () => mode,
    );
    const snapshot = snapshotOf([tree(1, 2, 2)]);
    surface.sync(snapshot, null);
    baker.calls[0]?.resolve(expectedRaster(standingObjects(snapshot)));
    await settle();
    const ground = groundOf(host);

    // The new size has not settled, so the flip grades the baked size the baker still holds.
    mode = 'dark';
    resolution = 2;
    surface.sync(snapshot, null);
    expect(baker.calls.map((call) => [call.width, call.height, call.mode])).toEqual([
      [MAP.w, MAP.h, 'natural'],
      [MAP.w, MAP.h, 'dark'],
    ]);
    expect(pixelsOf(ground)).toEqual(expectedRaster(standingObjects(snapshot)));
    baker.calls[1]?.resolve(expectedRaster(standingObjects(snapshot), 'dark'));
    await settle();
    expect(pixelsOf(ground)).toEqual(expectedRaster(standingObjects(snapshot), 'dark'));
    surface.sync(snapshot, null);
    expect(baker.calls).toHaveLength(2);
    surface.dispose();
    host.destroy();
  });
});
