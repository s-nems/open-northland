import { FOG_STATE, fx, nodeOfPosition } from '@open-northland/sim';
import {
  type Application,
  BufferImageSource,
  Container,
  Graphics,
  Mesh,
  Sprite,
  TextureSource,
  UniformGroup,
} from 'pixi.js';
import { afterEach, describe, expect, it } from 'vitest';
import { makeElevationField, NO_WATER, WaterGrid } from '../../../src/data/terrain/index.js';
import { buildWeatherField } from '../../../src/data/weather/field.js';
import type { MapObjectSprite } from '../../../src/gpu/map-objects/index.js';
import {
  markPixelArtSource,
  pixelArtMagnifyMode,
  setPixelArtMagnification,
  setWorldShadowStyle,
  worldShadowStyle,
} from '../../../src/gpu/pixel-art/registry.js';
import { BlockDraw } from '../../../src/gpu/terrain/block-draw.js';
import { buildGroundMask } from '../../../src/gpu/weather/ground-mask.js';
import { BASELINE_ENHANCEMENTS, WorldRenderer } from '../../../src/gpu/world-renderer/index.js';
import { mountPainterOrder, type WorldSceneLayers } from '../../../src/gpu/world-renderer/painter-order.js';
import { entity, fogViewOf, snapshotOf } from '../../support/fixtures.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

// The magnification mode and the shadow style are page globals and the suite shares a process, so a
// test that leaves one set would poison every file after it.
afterEach(() => {
  setPixelArtMagnification('off');
  setWorldShadowStyle(null);
});

/** The world layer, the first child of the renderer's scene on the stage. */
function worldLayerOf(app: Application): Container | undefined {
  return app.stage.getChildByLabel('world-scene')?.children[0] as Container | undefined;
}

/** An {@link Application} stub. Constructing the renderer wires Pixi containers and bakes one noise
 *  texture, read back here as empty, so the retained graph is readable; a field the stub lacks would
 *  throw rather than pass. */
function stubApp(): Application {
  return {
    stage: new Container(),
    screen: { width: 800, height: 600 },
    renderer: {
      resolution: 1,
      renderPipes: { batch: { addToBatch: () => undefined } },
      runners: { contextChange: { add: () => undefined, remove: () => undefined } },
      render: () => undefined,
      extract: { pixels: () => ({ pixels: new Uint8Array(0) }) },
    },
    render: () => undefined,
  } as unknown as Application;
}

const SLOTS = [
  'terrain',
  'decorShadows',
  'decor',
  'roads',
  'groundResources',
  'bloodGround',
  'footprints',
  'wakes',
  'weatherGround',
  'templeGlow',
  'rememberedPlots',
  'fog',
  'constructionPlots',
  'placementWash',
  'placementGround',
  'viewOverlay',
  'selection',
  'bones',
  'sprites',
  'occlusionGhosts',
  'orderMarkers',
  'constructionSigns',
  'bubbles',
  'experienceStars',
  'hearts',
  'importMarkers',
  'groupNumbers',
  'rallyBanners',
  'viewMarks',
  'mapPings',
  'geometryDebug',
] as const satisfies readonly (keyof WorldSceneLayers)[];

describe('mountPainterOrder', () => {
  it('mounts every slot back to front, in the order that decides what draws over what', () => {
    const layers = Object.fromEntries(
      SLOTS.map((slot) => [slot, new Container()]),
    ) as unknown as WorldSceneLayers;
    const world = new Container();
    mountPainterOrder(world, layers);
    expect(world.children).toEqual(SLOTS.map((slot) => layers[slot]));
  });
});

/** Every {@link Sprite} in the retained graph under `root`. */
function spritesUnder(root: Container): Sprite[] {
  const found: Sprite[] = [];
  const pending: Container[] = [root];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node instanceof Sprite) found.push(node);
    pending.push(...node.children);
  }
  return found;
}

/** The shared water uniform group of the first shaded terrain mesh under `root`, the blocks a terrain
 *  draw holds out of the graph included. */
function waveUniformsUnder(root: Container): UniformGroup {
  const pending: Container[] = [root];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    const group = node instanceof Mesh ? node.shader?.resources.waveVars : undefined;
    if (group instanceof UniformGroup) return group;
    pending.push(...node.children);
    if (node instanceof BlockDraw) pending.push(...node.blocks.children);
  }
  throw new Error('no shaded terrain mesh');
}

describe('WorldRenderer scene graph', () => {
  it('routes each enhancement to its own layer', () => {
    const app = stubApp();
    const renderer = new WorldRenderer(app);
    const source = new BufferImageSource({ resource: new Uint8Array(64 * 64 * 4), width: 64, height: 64 });
    const tile = { pageKey: 'ground', coordsA: [0, 0, 63, 63, 0, 63], coordsB: [0, 0, 63, 0, 63, 63] };
    renderer.setTerrain(
      {
        width: 2,
        height: 1,
        typeIds: [0, 0],
        brightness: [127, 127],
        ground: { patterns: ['block meadow 00', 'block water 01'], a: [0, 1], b: [0, 1] },
      },
      { pages: new Map([['ground', source]]), cellFor: () => undefined, groundFor: () => tile },
    );
    const treeSource = new BufferImageSource({ resource: new Uint8Array(8 * 8 * 4), width: 8, height: 8 });
    const tree: MapObjectSprite = {
      x: 200,
      y: 200,
      source: treeSource,
      frames: [{ x: 0, y: 0, width: 8, height: 8, offsetX: -4, offsetY: -7 }],
      scale: 0.5,
      decor: false,
      phase: 0,
      sway: 0.01,
    };
    renderer.setMapObjects([tree]);
    const frame = {
      snapshot: snapshotOf([]),
      camera: { offsetX: 0, offsetY: 0, scale: 1 },
      tick: 20,
      alpha: 0.5,
    };
    renderer.update(frame);
    const swayed = spritesUnder(app.stage).find((sprite) => sprite.texture.source === treeSource);
    if (swayed === undefined) throw new Error('no swaying tree');
    const stillX = swayed.x;

    const water = waveUniformsUnder(app.stage);
    const magnifyOff = pixelArtMagnifyMode();

    // Each enhancement drives one layer, so every other observable has to hold still beside it.
    renderer.setGraphicsEnhancements({ ...BASELINE_ENHANCEMENTS, environmentMotion: true });
    renderer.update(frame);
    expect(swayed.x).not.toBe(stillX);
    expect(water.uniforms.uEnhancedWater).toBe(0);
    expect(water.uniforms.uEnhancedSampling).toBe(0);
    expect(worldShadowStyle()).toBeNull();
    expect(pixelArtMagnifyMode()).toBe(magnifyOff);

    renderer.setGraphicsEnhancements({ ...BASELINE_ENHANCEMENTS, enhancedWater: true });
    renderer.update(frame);
    expect(water.uniforms.uEnhancedWater).toBe(1);
    expect(water.uniforms.uEnhancedSampling).toBe(0);
    expect(swayed.x).toBe(stillX);

    renderer.setGraphicsEnhancements({ ...BASELINE_ENHANCEMENTS, softShadows: true });
    expect(worldShadowStyle()).not.toBeNull();
    expect(water.uniforms.uEnhancedWater).toBe(0);
    expect(pixelArtMagnifyMode()).toBe(magnifyOff);

    renderer.setGraphicsEnhancements({
      ...BASELINE_ENHANCEMENTS,
      enhancedSampling: true,
      pixelArtScaler: 'xbrz',
    });
    expect(water.uniforms.uEnhancedSampling).toBe(1);
    expect(worldShadowStyle()).toBeNull();
    const sharp = pixelArtMagnifyMode();
    renderer.setGraphicsEnhancements({
      ...BASELINE_ENHANCEMENTS,
      enhancedSampling: true,
      pixelArtScaler: 'xbr',
    });
    expect(new Set([magnifyOff, sharp, pixelArtMagnifyMode()]).size).toBe(3);

    renderer.setGraphicsEnhancements(BASELINE_ENHANCEMENTS);
    expect(pixelArtMagnifyMode()).toBe(magnifyOff);
    expect(water.uniforms.uEnhancedSampling).toBe(0);
    renderer.dispose();
    source.destroy();
    treeSource.destroy();
  });

  it('keeps enhanced camera motion subpixel and restores device alignment when switched off', () => {
    const app = stubApp();
    const renderer = new WorldRenderer(app, { viewSmoothing: true });
    const world = worldLayerOf(app);
    if (world === undefined) throw new Error('missing world layer');
    const frame = { snapshot: snapshotOf([]), camera: { offsetX: 0.25, offsetY: -0.25, scale: 2 } };
    renderer.update(frame);
    expect(world.x).toBe(0);
    expect(world.y).toBeCloseTo(0);
    renderer.setGraphicsEnhancements({ ...BASELINE_ENHANCEMENTS, enhancedSampling: true });
    renderer.update(frame);
    expect(world.x).toBe(0.25);
    expect(world.y).toBe(-0.25);
    renderer.setGraphicsEnhancements(BASELINE_ENHANCEMENTS);
    renderer.update(frame);
    expect(world.x).toBe(0);
    expect(world.y).toBeCloseTo(0);
    expect(frame.camera.offsetX).toBe(0.25);
    renderer.dispose();
  });

  it('toggles enhanced RGBA sampling independently of the legacy view-smoothing option', () => {
    const app = stubApp();
    const source = new TextureSource({ width: 8, height: 8, scaleMode: 'nearest' });
    markPixelArtSource(source); // the original's loader marks its pages; the art filter claims those
    const renderer = new WorldRenderer(app, {
      viewSmoothing: false,
      sheet: {
        source,
        atlas: {
          width: 8,
          height: 8,
          frames: new Map([[1, { x: 0, y: 0, width: 8, height: 8, offsetX: 0, offsetY: 0 }]]),
        },
        bindings: { building: 1, settler: 1, resource: 1 },
      },
    });
    const frame = {
      snapshot: snapshotOf([entity(1, 0, 0, { Building: {} })]),
      camera: { offsetX: 100, offsetY: 100, scale: 0.5 },
    };
    renderer.update(frame); // register the drawn page
    renderer.update(frame);
    expect(source.scaleMode).toBe('nearest');
    renderer.setGraphicsEnhancements({ ...BASELINE_ENHANCEMENTS, enhancedSampling: true });
    renderer.update(frame);
    expect(source.scaleMode).toBe('linear');
    renderer.setGraphicsEnhancements(BASELINE_ENHANCEMENTS);
    renderer.update(frame);
    expect(source.scaleMode).toBe('nearest');
    renderer.dispose();
    source.destroy();
  });

  it('mounts the world layer under the screen chrome, with the whole painter order inside it', () => {
    const app = stubApp();
    const renderer = new WorldRenderer(app);
    const world = worldLayerOf(app);
    expect(world).toBeInstanceOf(Container);
    expect((world as Container).children).toHaveLength(SLOTS.length);
    renderer.dispose();
  });

  it('draws the control-group numbers only while they are shown', () => {
    const app = stubApp();
    const renderer = new WorldRenderer(app);
    const SETTLER = 1;
    const frame = {
      snapshot: snapshotOf([entity(SETTLER, 3, 4, { Settler: {}, Owner: { player: 0 } })]),
      camera: { offsetX: 0, offsetY: 0, scale: 1 },
      groupNumbers: new Map([[SETTLER, ['1']]]),
    };
    const world = worldLayerOf(app) as Container;
    const labels = world.children[SLOTS.indexOf('groupNumbers')] as Container;

    renderer.update(frame);
    expect(labels.children).toHaveLength(0);
    renderer.setGroupNumbersShown(true);
    renderer.update(frame);
    expect(labels.children).toHaveLength(1);
    renderer.setGroupNumbersShown(false);
    renderer.update(frame);
    expect(labels.children).toHaveLength(0);
    renderer.dispose();
  });

  it('moves a site whose building leaves sight from the live foundation layer to the remembered one', () => {
    const app = stubApp();
    const renderer = new WorldRenderer(app);
    const SITE = 1;
    const SITE_TILE = { x: 5, y: 4 };
    const site = entity(SITE, SITE_TILE.x, SITE_TILE.y, {
      Building: { buildingType: 7, look: 1, built: 0, level: 0 },
      UnderConstruction: {},
      Owner: { player: 0 },
    });
    const { hx, hy } = nodeOfPosition(fx.fromInt(SITE_TILE.x), fx.fromInt(SITE_TILE.y));
    const anchor = { col: hx, row: hy };
    const plots = [{ ref: SITE, foundation: true, anchor, cells: [anchor, { col: hx + 2, row: hy }] }];
    const snapshot = snapshotOf([site]);
    const world = worldLayerOf(app) as Container;
    /** Whether the plot layer in `slot` drew any foundation. */
    const draws = (slot: keyof WorldSceneLayers): boolean => {
      const passes = world.children[SLOTS.indexOf(slot)]?.children ?? [];
      return passes.some((pass) => pass.children.some((decal) => decal instanceof Graphics && decal.visible));
    };
    // On an even row the stagger is 0, so the site's cell is its tile.
    const frame = (state: number, generation: number): void => {
      renderer.updateFog(fogViewOf(new Map([[`${SITE_TILE.x},${SITE_TILE.y}`, state]]), generation));
      renderer.updateConstructionPlots(plots);
      renderer.update({ snapshot, camera: { offsetX: 0, offsetY: 0, scale: 1 } });
    };

    frame(FOG_STATE.VISIBLE, 1);
    expect([draws('constructionPlots'), draws('rememberedPlots')]).toEqual([true, false]);
    frame(FOG_STATE.EXPLORED, 2);
    expect([draws('constructionPlots'), draws('rememberedPlots')]).toEqual([false, true]);
    frame(FOG_STATE.VISIBLE, 3);
    expect([draws('constructionPlots'), draws('rememberedPlots')]).toEqual([true, false]);
    renderer.dispose();
  });

  it('drops the whole graph on dispose', () => {
    const app = stubApp();
    const renderer = new WorldRenderer(app);
    expect(app.stage.children.length).toBeGreaterThan(0);
    renderer.dispose();
    expect(app.stage.children).toHaveLength(0);
  });
});

describe('WorldRenderer.updateTerrainRegion', () => {
  /** The weather mask texels the ground reactions sample under `root`. */
  function weatherMaskUnder(root: Container): number[] {
    const pending: Container[] = [root];
    for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
      const mask = node instanceof Mesh ? node.shader?.resources.uGroundTex : undefined;
      if (mask instanceof BufferImageSource) return [...(mask.resource as Uint8Array)];
      pending.push(...node.children);
    }
    throw new Error('no ground reactions mesh');
  }

  it('clips an edit reaching past the map, leaving the cells beside the edge as they were', () => {
    const width = 6;
    const height = 4;
    const cells = width * height;
    const a = new Array<number>(cells).fill(0);
    const ground = { patterns: ['block meadow 00', 'block water 01'], a, b: a };
    const elevation = Array.from({ length: cells }, (_, i) => (i * 5) % 40);
    const app = stubApp();
    const renderer = new WorldRenderer(app);
    const source = new BufferImageSource({ resource: new Uint8Array(64 * 64 * 4), width: 64, height: 64 });
    const tile = { pageKey: 'ground', coordsA: [0, 0, 63, 63, 0, 63], coordsB: [0, 0, 63, 0, 63, 63] };
    renderer.setTerrain(
      {
        width,
        height,
        typeIds: new Array(cells).fill(0),
        brightness: new Array(cells).fill(127),
        elevation,
        ground,
      },
      { pages: new Map([['ground', source]]), cellFor: () => undefined, groundFor: () => tile },
    );
    const area = { min: { hx: 0, hy: 0 }, max: { hx: 2 * width - 1, hy: 2 * height - 1 } };
    renderer.setWeatherField(
      buildWeatherField([{ weather: 'rain', ...area, density: 5000 }], 2 * width, 2 * height),
    );
    renderer.update({ snapshot: snapshotOf([]), camera: { offsetX: 0, offsetY: 0, scale: 1 } });
    // Water and a hill painted into the last two columns, by a box reaching two columns past them.
    for (let row = 1; row <= 2; row++) {
      for (let col = width - 2; col < width; col++) {
        a[row * width + col] = 1;
        elevation[row * width + col] = 200;
      }
    }
    renderer.updateTerrainRegion({ minCol: width - 2, maxCol: width + 1, minRow: 1, maxRow: 2 }, 'ground');
    renderer.updateTerrainRegion({ minCol: -3, maxCol: -1, minRow: 0, maxRow: height - 1 }, 'height');
    const water = WaterGrid.of(ground, width, height)?.field ?? NO_WATER;
    const full = buildGroundMask(width, height, water, makeElevationField(elevation, width, height));
    expect(weatherMaskUnder(app.stage)).toEqual([...full.data]);
    renderer.dispose();
    source.destroy();
  });
});
