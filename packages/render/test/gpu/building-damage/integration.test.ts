import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import { type Entity, fx, ONE } from '@open-northland/sim';
import { Container, Mesh, Sprite, Texture, TextureSource } from 'pixi.js';
import { afterEach, expect, it, vi } from 'vitest';
import { COLLAPSE_LIFETIME_TICKS, COLLAPSE_TICKS } from '../../../src/data/effects/collapse.js';
import type { ElevationField } from '../../../src/data/terrain/index.js';
import { BuildingDamage } from '../../../src/gpu/building-damage/building-damage.js';
import { CollapseLayer } from '../../../src/gpu/demolition/collapse-layer.js';
import { OutlineSprite, SelectionSprite } from '../../../src/gpu/selection/sprite-effect.js';
import { type PoolFrame, SpritePool } from '../../../src/gpu/sprite-pool/index.js';
import * as drawable from '../../../src/gpu/textures/drawable-resource.js';
import { RecolouredPageSource } from '../../../src/gpu/textures/recoloured-pages.js';
import type { SpriteSheet } from '../../../src/gpu/textures/sprite-sheet.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { entity, lookBinding, snapshotOf } from '../../support/fixtures.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

const REF = 1 as Entity;
const SIZE = 100;
const FLAT: ElevationField = { maxLift: 0, liftAt: () => 0, liftAtNode: () => 0 };
const VIEW = { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 };

function mockCanvas(): void {
  vi.spyOn(drawable, 'isDrawableResource').mockReturnValue(true);
  vi.spyOn(drawable, 'readable2dContext').mockImplementation(
    (width, height) =>
      ({
        canvas: { width, height },
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        putImageData: vi.fn(),
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let at = 0; at < data.length; at += 4) data.set([150, 110, 80, 255], at);
          return { data };
        },
      }) as unknown as CanvasRenderingContext2D,
  );
}

function frame(hitpoints: number | null, tick: number, viewport = VIEW): PoolFrame {
  const house = entity(REF, 0, 0, {
    Building: { buildingType: 1, look: 1, built: ONE, level: 0 },
    Health: { hitpoints, max: 1000 },
  });
  return {
    snapshot: snapshotOf(hitpoints === null ? [] : [house], tick),
    tick,
    viewport,
    camera: { offsetX: 0, offsetY: 0 },
    screenW: 800,
    screenH: 600,
    elevation: FLAT,
    alpha: 0,
    buildingDamage: true,
    selection: new Set([REF]),
    selectionStyle: 'outline',
  };
}

/** The selected body's outline quads must follow its current texture before the next world render. */
function selectedTexture(layer: Container): Texture {
  const house = layer.children[0];
  if (house === undefined) throw new Error('Missing selected house');
  const body = house.children.find((child) => child instanceof SelectionSprite);
  if (!(body instanceof SelectionSprite)) throw new Error('Missing building body');
  const outline = house.children[0];
  expect(outline?.children).toHaveLength(2);
  for (const quad of outline?.children ?? []) {
    if (!(quad instanceof OutlineSprite)) throw new Error('Missing outline quad');
    expect(quad.bodyTexture).toBe(body.texture);
    expect(quad.texture.source).toBe(body.texture.source);
    expect(quad.texture.destroyed).toBe(false);
  }
  return body.texture;
}

afterEach(() => vi.restoreAllMocks());

it('keeps selected textures current through live settings and repair, then leases the damaged body through collapse', () => {
  mockCanvas();
  const source = new TextureSource({ width: SIZE, height: SIZE });
  const sheet: SpriteSheet = {
    source,
    atlas: {
      width: SIZE,
      height: SIZE,
      frames: new Map([[1, { x: 0, y: 0, width: SIZE, height: SIZE, offsetX: -SIZE / 2, offsetY: -SIZE }]]),
    },
    bindings: { building: 1, settler: 1, resource: 1 },
  };
  const layer = new Container();
  const textures = new TextureCache();
  const pool = new SpritePool(layer, textures, sheet, undefined, undefined, undefined);
  const collapses = new CollapseLayer(
    layer,
    textures,
    sheet,
    (ref) => pool.captureBuildingDamage(ref),
    undefined,
  );
  try {
    pool.reconcile(frame(1000, 1));
    const pristine = selectedTexture(layer);
    const damagedFrame = frame(100, 2);
    pool.reconcile(damagedFrame);
    const firstBake = selectedTexture(layer);
    expect(firstBake).not.toBe(pristine);

    // The same snapshot and clock exercise a setting flip while paused.
    pool.reconcile({ ...damagedFrame, buildingDamage: false });
    expect(selectedTexture(layer)).toBe(pristine);
    expect(firstBake.destroyed).toBe(true);
    pool.reconcile(damagedFrame);
    const secondBake = selectedTexture(layer);
    expect(secondBake).not.toBe(pristine);

    pool.reconcile(frame(1000, 3));
    expect(selectedTexture(layer)).toBe(pristine);
    expect(secondBake.destroyed).toBe(true);
    pool.reconcile(frame(100, 4));
    const lastBake = selectedTexture(layer);
    expect(lastBake).not.toBe(pristine);

    // The runtime ingests events before reconciling the snapshot that has lost the building.
    const deathTick = 5;
    collapses.ingest(
      [
        {
          kind: 'buildingDestroyed',
          entity: REF,
          player: 0,
          buildingType: 1,
          look: 1,
          built: ONE,
          at: { hx: 0, hy: 0 },
        },
      ],
      deathTick,
    );
    pool.reconcile(frame(null, deathTick));
    expect(layer.children).toHaveLength(0);
    expect(lastBake.destroyed).toBe(false);
    collapses.draw(FLAT, VIEW, deathTick);
    expect(layer.children).toHaveLength(1);
    const body = layer.children[0]?.children[0];
    if (!(body instanceof Mesh)) throw new Error('Missing collapsing body');
    const collapseView = body.texture;
    expect(collapseView.source).toBe(lastBake.source);
    expect(collapseView.frame).toEqual(lastBake.frame);
    expect(body.position).toMatchObject({ x: -SIZE / 2, y: -SIZE });

    collapses.draw(FLAT, VIEW, deathTick + COLLAPSE_TICKS / 2);
    expect(collapseView.frame.height).toBe(SIZE);
    expect(body.position).toMatchObject({ x: -SIZE / 2, y: -SIZE });
    expect(lastBake.frame.height).toBe(SIZE);
    expect(lastBake.destroyed).toBe(false);
    const expiry = deathTick + COLLAPSE_LIFETIME_TICKS;
    collapses.ingest([], expiry);
    collapses.draw(FLAT, VIEW, expiry);
    expect(layer.children).toHaveLength(0);
    expect(lastBake.destroyed).toBe(true);
    expect(collapseView.destroyed).toBe(true);
  } finally {
    collapses.destroy();
    pool.destroy();
    textures.clear();
    source.destroy();
    layer.destroy({ children: true });
  }
});

it('resolves a culled building collapse without reading the textures its last bind left behind', () => {
  mockCanvas();
  const source = new TextureSource({ width: SIZE, height: SIZE });
  const sheet: SpriteSheet = {
    source,
    atlas: {
      width: SIZE,
      height: SIZE,
      frames: new Map([[1, { x: 0, y: 0, width: SIZE, height: SIZE, offsetX: -SIZE / 2, offsetY: -SIZE }]]),
    },
    bindings: { building: 1, settler: 1, resource: 1 },
  };
  const layer = new Container();
  const textures = new TextureCache();
  const pool = new SpritePool(layer, textures, sheet, undefined, undefined, undefined);
  const elsewhere = { minX: 5000, minY: 5000, maxX: 6000, maxY: 6000 };
  try {
    pool.reconcile(frame(100, 1));
    const body = layer.children[0]?.children.find((child) => child instanceof Sprite);
    if (!(body instanceof Sprite)) throw new Error('Missing building body');
    pool.reconcile(frame(100, 2, elsewhere));
    expect(layer.children).toHaveLength(0);
    // A construction reveal bake evicted while its building was off screen.
    const evicted = new Texture({ source: new TextureSource({ width: SIZE, height: SIZE }) });
    body.texture = evicted;
    evicted.destroy(true);
    expect(() => pool.captureBuildingDamage(REF)).not.toThrow();
    expect(pool.captureBuildingDamage(REF)).toBeUndefined();
  } finally {
    pool.destroy();
    textures.clear();
    source.destroy();
    layer.destroy({ children: true });
  }
});

it('hands each collapsing body the layer its slot bound, past a stage shadow the bind could not bake', () => {
  mockCanvas();
  // The stage shadow's own size, which no canvas can be had for here, so its bind draws nothing.
  const SHADOW_W = 7;
  const SHADOW_H = 5;
  const canvasFor = vi.mocked(drawable.readable2dContext).getMockImplementation();
  vi.mocked(drawable.readable2dContext).mockImplementation((width, height) =>
    width === SHADOW_W && height === SHADOW_H ? null : (canvasFor?.(width, height) ?? null),
  );
  const page = new RecolouredPageSource(
    sparseIndexedSheet(new Uint8Array(SIZE * SIZE * 2).fill(255), SIZE, SIZE),
  );
  const BODY_BOB = 1;
  const SHADOW_BOB = 2;
  const bodyFrame = { x: 0, y: 0, width: SIZE, height: SIZE / 2, offsetX: -SIZE / 2, offsetY: -SIZE };
  const shadowFrame = { x: 0, y: SIZE / 2, width: SHADOW_W, height: SHADOW_H, offsetX: 0, offsetY: 0 };
  // The body's half of the time sheet is timed; the shadow's 8-bit frame below it is not.
  const values = new Uint8Array(SIZE * SIZE);
  values.fill(1, 0, (SIZE * SIZE) / 2);
  const houses = {
    source: page,
    atlas: {
      width: SIZE,
      height: SIZE,
      frames: new Map([
        [BODY_BOB, bodyFrame],
        [SHADOW_BOB, shadowFrame],
      ]),
    },
    times: { width: SIZE, height: SIZE, values },
  };
  const stage = { layer: 'houses', bob: BODY_BOB, shadowBob: SHADOW_BOB, fromPct: 0, toPct: 100 };
  const sheet: SpriteSheet = {
    source: page,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: {
      settler: 1,
      resource: 1,
      building: lookBinding(
        { 1: { body: { layer: 'houses', bob: BODY_BOB }, construction: [[stage]] } },
        { default: 1 },
      ),
    },
    families: { houses },
  };
  const layer = new Container();
  const textures = new TextureCache();
  const pool = new SpritePool(layer, textures, sheet, undefined, undefined, undefined);
  const site = entity(REF, 0, 0, {
    Building: { buildingType: 1, look: 1, built: fx.fromFloat(0.5), level: 0 },
    UnderConstruction: { labor: 0 },
    Health: { hitpoints: 1000, max: 1000 },
  });
  try {
    pool.reconcile({ ...frame(1000, 1), snapshot: snapshotOf([site], 1) });
    const capture = vi.spyOn(BuildingDamage.prototype, 'capture');
    pool.captureBuildingDamage(REF);
    const [, sprites, layerOf] = capture.mock.calls[0] ?? [];
    // The site's outline and its stage, each read from the layer it drew: none takes the shadow's.
    expect(sprites?.map((sprite) => layerOf?.(sprite)?.frame)).toEqual([bodyFrame, bodyFrame]);
  } finally {
    pool.destroy();
    textures.clear();
    page.destroy();
    layer.destroy({ children: true });
  }
});
