import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import type { TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { FOOT_OVERLAY_STRIPS } from '../../../../src/gpu/ground-foot/index.js';
import { resolvesWithoutClock } from '../../../../src/gpu/sprite-pool/layers/resolve.js';
import { RecolouredPageSource } from '../../../../src/gpu/textures/recoloured-pages.js';
import {
  type BuildTimeSheet,
  type ConstructionLayerRef,
  type DrawItem,
  type ResolvedLayer,
  resolveLayers,
  type SpriteAtlas,
  type SpriteLayer,
  type SpriteSheet,
} from '../../../../src/index.js';
import { lookBinding } from '../../../support/fixtures.js';

/** `resolveLayers` is a pure layer decision, so these fake sources are never touched. */
const source = {} as TextureSource;
const shadowSource = {} as TextureSource;

/** A resolve without the ground shade and cover a finished building or a palisade post sets its foot with. */
const withoutGroundOverlays = (layers: readonly ResolvedLayer[] | null): readonly ResolvedLayer[] =>
  (layers ?? []).filter((l) => l.groundFoot !== 'shade' && l.groundFoot !== 'cover');

/** A resolve without a site's finished body, which only its selection outline draws. */
const drawnStages = (layers: readonly ResolvedLayer[] | null): readonly ResolvedLayer[] =>
  (layers ?? []).filter((l) => l.outlineOnly !== true);

/** A resolve with each ground overlay's first strip standing for all of its strips. */
const oneStripEach = (layers: readonly ResolvedLayer[] | null): readonly ResolvedLayer[] =>
  (layers ?? []).filter((l) => (l.footStrip ?? 0) === 0);

/** An atlas entry at bob `n`, laid out at x=n so an assertion can read `frame.x` back as the bob id. */
const frame = (
  n: number,
): [number, { x: number; y: number; width: number; height: number; offsetX: number; offsetY: number }] => [
  n,
  { x: n, y: 0, width: 10, height: 10, offsetX: 0, offsetY: 0 },
];

describe('resolveLayers - kinds that bind no atlas layer', () => {
  const sheet: SpriteSheet = {
    source,
    atlas: { width: 100, height: 10, frames: new Map([frame(1)]) },
    bindings: { settler: 1, resource: 1, building: 1 },
  };
  const item = (kind: DrawItem['kind']): DrawItem => ({ kind, ref: 1, x: 0, y: 0, depth: 0 });

  it('draws the placeholder for a terrain tile (tiles bind by landscape typeId)', () => {
    expect(resolveLayers(sheet, item('tile'), 0)).toBeNull();
  });

  it('draws the placeholder for a projectile (no arrow bob is extracted)', () => {
    expect(resolveLayers(sheet, item('projectile'), 0)).toBeNull();
  });
});

describe('resolveLayers - an arrow drawn at its shot shape', () => {
  const ARROW = 1;
  const ROCK = 2;
  const EAST_VALENCY = 1;
  const SOUTH_VALENCY = 0;
  const arrowAtlas: SpriteAtlas = { width: 100, height: 10, frames: new Map([0, 1, 2, 3, 212].map(frame)) };
  const sheet: SpriteSheet = {
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: {
      settler: 1,
      resource: 1,
      building: 1,
      munition: {
        byMunition: {
          [ARROW]: { layer: 'arrow', valencies: [[0], [1], [2], [3]], loop: true, directional: true },
          [ROCK]: { layer: 'arrow', valencies: [[212]], loop: true, directional: false },
        },
        trailByMunition: {},
      },
    },
    families: { arrow: { source, atlas: arrowAtlas } },
  };
  const long = { length: 1.3, thickness: 1.25 };
  const shot = (fields: Partial<DrawItem>): DrawItem => ({
    kind: 'projectile',
    ref: 7,
    x: 0,
    y: 0,
    depth: 0,
    munition: ARROW,
    rotation: 0,
    ...fields,
  });

  it("stretches the heading frame along that frame's own heading, the same record every frame", () => {
    const east = resolveLayers(sheet, shot({ shotShape: long }), 0);
    expect(east?.[0]?.frame.x).toBe(EAST_VALENCY);
    expect(east?.[0]?.stretch).toEqual({ along: 0, by: long.length, across: long.thickness });
    expect(resolveLayers(sheet, shot({ shotShape: long }), 1)?.[0]).toBe(east?.[0]);
    const south = resolveLayers(sheet, shot({ shotShape: long, rotation: Math.PI / 2 }), 0);
    expect(south?.[0]?.frame.x).toBe(SOUTH_VALENCY);
    expect(south?.[0]?.stretch?.along).toBeCloseTo(Math.PI / 2);
  });

  it('keeps the authored frame for an arrow without a shape and for an undirected shot', () => {
    expect(resolveLayers(sheet, shot({}), 0)?.[0]?.stretch).toBeUndefined();
    expect(resolveLayers(sheet, shot({ munition: ROCK, shotShape: long }), 0)?.[0]?.stretch).toBeUndefined();
  });
});

describe('resolveLayers - the animated building overlay is bounds-exempt', () => {
  const MILL_LOOK = 5;
  // The `miller` family atlas carries the bladeless body (70), the still blade (76) and one spin
  // frame (85).
  const atlas: SpriteAtlas = { width: 100, height: 10, frames: new Map([frame(70), frame(76), frame(85)]) };
  const sheet: SpriteSheet = {
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: {
      settler: 1,
      resource: 1,
      building: lookBinding(
        {
          [MILL_LOOK]: {
            body: { layer: 'miller', bob: 70 },
            overlay: [{ layer: 'miller', idle: 76, working: [85] }],
          },
        },
        { default: 70 },
      ),
    },
    families: { miller: { source, atlas } },
  };
  const mill: DrawItem = { kind: 'building', ref: 1, x: 0, y: 0, depth: 0, typeId: 13, look: MILL_LOOK };

  it('keeps only the body in the entity box: the rotor and the ground overlays are bounds-exempt', () => {
    const layers = resolveLayers(sheet, mill, 0) ?? [];
    // Each overlay draws as its strips in a row.
    expect(layers.filter((l) => l.groundFoot === 'shade').map((l) => l.footStrip)).toEqual(
      Array.from({ length: FOOT_OVERLAY_STRIPS }, (_, strip) => strip),
    );
    // The rotor leaves the bounds union, so the selection ring and the portrait framing read the stable
    // body box while the spin frames breathe; the foot's shade and cover spill past the body.
    expect(
      oneStripEach(layers).map((l) => [l.frame.x, l.groundFoot ?? null, l.boundsExempt ?? false]),
    ).toEqual([
      [70, 'shade', true],
      [70, 'body', false],
      [70, 'cover', true],
      [76, null, true],
    ]);
  });
});

describe('resolveLayers - connected palisades', () => {
  const atlas: SpriteAtlas = {
    width: 100,
    height: 10,
    frames: new Map([0, 1, 2, 10, 11, 12, 20, 21, 22, 30].map(frame)),
  };
  const sheet: SpriteSheet = {
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: {
      settler: 1,
      resource: 1,
      building: 1,
      palisade: {
        variantOrder: [691, 692, 693],
        byGfxIndex: {
          691: [
            { layer: 'wall', bob: 20 },
            { layer: 'wall', bob: 10 },
            { layer: 'wall', bob: 0 },
          ],
          692: [
            { layer: 'wall', bob: 21 },
            { layer: 'wall', bob: 11 },
            { layer: 'wall', bob: 1 },
          ],
          693: [
            { layer: 'wall', bob: 22 },
            { layer: 'wall', bob: 12 },
            { layer: 'wall', bob: 2 },
          ],
        },
        default: { layer: 'wall', bob: 0 },
      },
      stockpile: { byGood: {}, flag: [{ layer: 'goods', bob: 30 }], default: 30 },
    },
    families: { wall: { source, atlas }, goods: { source, atlas } },
  };

  it('draws the endpoint plus the two one-third posts, cycling source variants', () => {
    const item: DrawItem = {
      kind: 'palisade',
      ref: 1,
      x: 0,
      y: 0,
      depth: 0,
      gfxIndex: 691,
      palisadePosts: [
        { dx: 10, dy: 3, gfxIndex: 691, variantStep: 1 },
        { dx: 20, dy: 6, gfxIndex: 691, variantStep: 2 },
      ],
    };
    expect(
      withoutGroundOverlays(resolveLayers(sheet, item, 0)).map((layer) => [
        layer.frame.x,
        layer.dx ?? 0,
        layer.dy ?? 0,
      ]),
    ).toEqual([
      [0, 0, 0],
      [1, 10, 3],
      [2, 20, 6],
    ]);
  });

  it('paints posts on an edge running up the screen behind the endpoint that owns them', () => {
    const item: DrawItem = {
      kind: 'palisade',
      ref: 1,
      x: 0,
      y: 0,
      depth: 0,
      gfxIndex: 691,
      palisadePosts: [
        { dx: 10, dy: -13, gfxIndex: 691, variantStep: 1 },
        { dx: 20, dy: -26, gfxIndex: 691, variantStep: 2 },
      ],
    };
    expect(
      withoutGroundOverlays(resolveLayers(sheet, item, 0)).map((layer) => [layer.frame.x, layer.dy ?? 0]),
    ).toEqual([
      [2, -26],
      [1, -13],
      [0, 0],
    ]);
  });

  it('sets every post into the ground: all shades under all bodies, each cover over its own post', () => {
    const item: DrawItem = {
      kind: 'palisade',
      ref: 1,
      x: 0,
      y: 0,
      depth: 0,
      gfxIndex: 691,
      palisadePosts: [{ dx: 10, dy: -13, gfxIndex: 691, variantStep: 1 }],
    };
    expect(
      oneStripEach(resolveLayers(sheet, item, 0)).map((layer) => [
        layer.frame.x,
        layer.groundFoot,
        layer.dy ?? 0,
      ]),
    ).toEqual([
      [0, 'shade', 0],
      [1, 'shade', -13],
      [1, 'body', -13],
      [1, 'cover', -13],
      [0, 'body', 0],
      [0, 'cover', 0],
    ]);
  });

  it('hides an unclaimed site and draws the ordinary work flag once a builder claims it', () => {
    const site: DrawItem = {
      kind: 'palisade',
      ref: 1,
      x: 0,
      y: 0,
      depth: 0,
      gfxIndex: 691,
      palisadeSite: 'unclaimed',
    };
    expect(resolveLayers(sheet, site, 0)).toEqual([]);
    expect(
      resolveLayers(sheet, { ...site, palisadeSite: 'claimed' }, 0)?.map((layer) => layer.frame.x),
    ).toEqual([30]);
  });

  it('hands back the same moved layer for an unchanged post, frame after frame', () => {
    const item: DrawItem = {
      kind: 'palisade',
      ref: 1,
      x: 0,
      y: 0,
      depth: 0,
      gfxIndex: 691,
      palisadePosts: [{ dx: 10, dy: 3, gfxIndex: 691, variantStep: 1 }],
    };
    const first = oneStripEach(resolveLayers(sheet, item, 0))[1];
    expect(first).toMatchObject({ dx: 10, dy: 3 });
    expect(oneStripEach(resolveLayers(sheet, item, 1))[1]).toBe(first);
  });

  it('uses the edge progress to keep connection posts at the lower construction height', () => {
    const item: DrawItem = {
      kind: 'palisade',
      ref: 1,
      x: 0,
      y: 0,
      depth: 0,
      gfxIndex: 691,
      palisadePosts: [{ dx: 10, dy: 0, gfxIndex: 691, variantStep: 1, builtPct: 10 }],
    };
    expect(withoutGroundOverlays(resolveLayers(sheet, item, 0)).map((layer) => layer.frame.x)).toEqual([
      0, 21,
    ]);
  });
});

describe('resolveLayers - construction reveal: per-pixel with time data, crop fallback without', () => {
  const atlas: SpriteAtlas = { width: 100, height: 10, frames: new Map([frame(70), frame(85)]) };
  const times = { width: 100, height: 10, values: new Uint8Array(100 * 10).fill(1) };
  const zeroTimes = { width: 100, height: 10, values: new Uint8Array(100 * 10) };
  // The stack reuses the finished body bob (70) as its top stage, as the house family does.
  const HOUSE_LOOK = 2;
  const NEXT_LOOK = 3;
  const NEXT_TIER = 14;
  const stack = [
    { layer: 'houses', bob: 85, fromPct: 0, toPct: 60 },
    { layer: 'houses', bob: 70, fromPct: 20, toPct: 100 },
  ];
  const building = lookBinding(
    { [HOUSE_LOOK]: { body: { layer: 'houses', bob: 70 }, construction: [stack] } },
    { default: 70 },
  );
  const site: DrawItem = {
    kind: 'building',
    ref: 1,
    x: 0,
    y: 0,
    depth: 0,
    typeId: 13,
    look: HOUSE_LOOK,
    builtPct: 30,
  };
  const sheetWith = (sheetTimes: BuildTimeSheet | undefined): SpriteSheet => ({
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: { settler: 1, resource: 1, building },
    families: { houses: sheetTimes !== undefined ? { source, atlas, times: sheetTimes } : { source, atlas } },
  });

  it('carries the finished body under the stages for the outline alone, from the first percent', () => {
    const layers = resolveLayers(sheetWith(undefined), { ...site, builtPct: 0 }, 0) ?? [];
    expect(layers.map((l) => [l.frame.x, l.outlineOnly, l.alpha, l.boundsExempt])).toEqual([
      [70, true, 0, true],
      [85, undefined, undefined, undefined],
    ]);
  });

  it('with a time sheet, every active stage reveals per-pixel in its own window - the finished bob too', () => {
    const layers = drawnStages(resolveLayers(sheetWith(times), site, 0));
    expect(layers.map((l) => [l.frame.x, l.reveal, l.revealWindow, l.times === times])).toEqual([
      [85, 0.3, [0, 60], true],
      [70, 0.3, [20, 100], true],
    ]);
  });

  it.each([
    ['without one', undefined],
    ['with one that is zero under every frame', zeroTimes],
  ])('%s, scaffold stages crop-reveal and the finished bob waits for completion', (_, sheetTimes) => {
    const layers = drawnStages(resolveLayers(sheetWith(sheetTimes), site, 0));
    expect(layers.map((l) => [l.frame.x, l.reveal, l.revealWindow ?? null, l.times ?? null])).toEqual([
      [85, 0.3, null, null],
    ]);
  });

  describe("a stage's own shadow bob", () => {
    const SHADOW_BOB = 40;
    const scaffold = { layer: 'houses', bob: 85, fromPct: 0, toPct: 60 };
    const body = { layer: 'houses', bob: 70, fromPct: 20, toPct: 100 };
    const shadowed = [scaffold, { ...body, shadowBob: SHADOW_BOB }];
    // The shadow bob's 8-bit frame is the one the time sheet leaves untimed.
    const stageTimes: BuildTimeSheet = {
      ...times,
      values: times.values.map((value, i) => (i % 100 >= 40 && i % 100 < 50 ? 0 : value)),
    };
    const indexedPage = new RecolouredPageSource(sparseIndexedSheet(new Uint8Array(2), 1, 1));
    const sheetFor = (
      stages: readonly ConstructionLayerRef[],
      sheetTimes: BuildTimeSheet | undefined,
      page: TextureSource = indexedPage,
    ) => {
      const base = sheetWith(sheetTimes);
      const houses = base.families?.houses;
      return {
        ...base,
        bindings: {
          ...base.bindings,
          building: lookBinding(
            { [HOUSE_LOOK]: { body: { layer: 'houses', bob: 70 }, construction: [[...stages]] } },
            { default: 70 },
          ),
        },
        families: {
          houses: {
            ...houses,
            source: page,
            atlas: { ...atlas, frames: new Map([...atlas.frames, frame(SHADOW_BOB)]) },
          },
        },
      } satisfies SpriteSheet;
    };

    it("lies under every stage, revealed in its stage's window", () => {
      const layers = drawnStages(resolveLayers(sheetFor(shadowed, stageTimes), site, 0));
      expect(
        layers.map((l) => [l.frame.x, l.timedShadow ?? false, l.boundsExempt ?? false, l.revealWindow]),
      ).toEqual([
        [SHADOW_BOB, true, true, [20, 100]],
        [85, false, false, [0, 60]],
        [70, false, false, [20, 100]],
      ]);
      expect(layers[0]?.reveal).toBe(0.3);
    });

    it('waits for its stage to begin, though a site below every stage draws its lowest', () => {
      const late = [{ ...body, shadowBob: SHADOW_BOB }];
      const layers = drawnStages(resolveLayers(sheetFor(late, stageTimes), { ...site, builtPct: 10 }, 0));
      expect(layers.map((l) => [l.frame.x, l.shadow ?? false])).toEqual([[70, false]]);
    });

    it('is not drawn from a timed frame, which is a body bob, nor where no time sheet or page in colour tells them apart', () => {
      const onBody = [scaffold, { ...body, shadowBob: scaffold.bob }];
      // Without a time sheet only the scaffold draws, crop-rising.
      const onScaffold = [{ ...scaffold, shadowBob: SHADOW_BOB }, body];
      for (const sheet of [
        sheetFor(onBody, stageTimes),
        sheetFor(onScaffold, undefined),
        sheetFor(shadowed, stageTimes, source),
      ]) {
        const layers = drawnStages(resolveLayers(sheet, site, 0));
        expect(layers.some((l) => l.shadow === true)).toBe(false);
      }
    });
  });

  it("carries an upgrade's next-tier body for the outline alone, over the old body it keeps", () => {
    const upgrading: SpriteSheet = {
      ...sheetWith(undefined),
      bindings: {
        settler: 1,
        resource: 1,
        building: lookBinding(
          {
            [HOUSE_LOOK]: {
              body: { layer: 'houses', bob: 70 },
              construction: [stack],
              upgrades: { [NEXT_TIER]: NEXT_LOOK },
            },
            [NEXT_LOOK]: { body: { layer: 'houses', bob: 85 } },
          },
          { default: 70 },
        ),
      },
    };
    const { builtPct: _, ...built } = site;
    const upgrade: DrawItem = { ...built, upgradePct: 0, upgradeTypeId: NEXT_TIER };
    const layers = withoutGroundOverlays(resolveLayers(upgrading, upgrade, 0));
    expect(layers.map((l) => [l.frame.x, l.outlineOnly ?? false])).toEqual([
      [70, false],
      [85, true],
    ]);
  });
});

describe('resolveLayers - a human character casts its body twin silhouette', () => {
  const bodySource = {} as TextureSource;
  const headSource = {} as TextureSource;
  /** The plain walk gait, the trader's cart-pulling gait, and a bob the twin holds no silhouette for. */
  const WALK_BOB = 3;
  const CART_BOB = 9;
  const UNSHADOWED_BOB = 4;
  const bodyAtlas: SpriteAtlas = {
    width: 64,
    height: 10,
    frames: new Map([frame(WALK_BOB), frame(CART_BOB), frame(UNSHADOWED_BOB)]),
  };
  const shadowAtlas: SpriteAtlas = {
    width: 64,
    height: 10,
    frames: new Map([frame(WALK_BOB), frame(CART_BOB)]),
  };
  const body = { source: bodySource, atlas: bodyAtlas, shadow: { source: shadowSource, atlas: shadowAtlas } };
  const sheetAt = (bob: number, heads?: readonly SpriteLayer[]): SpriteSheet => ({
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: { settler: 1, resource: 1, building: 1 },
    characters: {
      byJob: {},
      default: { body, binding: { idle: bob }, ...(heads !== undefined ? { heads } : {}) },
    },
  });
  const settler: DrawItem = { kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, state: 'idle' };
  /** `[bob, from the silhouette twin, shadow, cast, boundsExempt]` per resolved layer. */
  const readLayers = (bob: number, heads?: readonly SpriteLayer[]) =>
    (resolveLayers(sheetAt(bob, heads), settler, 0) ?? []).map((l) => [
      l.frame.x,
      l.source === shadowSource,
      l.shadow ?? false,
      l.cast ?? false,
      l.boundsExempt ?? false,
    ]);

  it('puts the projected body frame under the silhouette, both bounds-exempt and unpickable', () => {
    expect(readLayers(WALK_BOB)).toEqual([
      [WALK_BOB, false, true, true, true],
      [WALK_BOB, true, true, false, true],
      [WALK_BOB, false, false, false, false],
    ]);
  });

  it('marks the silhouette as the one the cast replaces', () => {
    const layers = resolveLayers(sheetAt(WALK_BOB), settler, 0) ?? [];
    expect(layers.map((l) => l.castReplaced ?? false)).toEqual([false, true, false]);
  });

  it('shadows a cart-pulling gait from the same twin (the vehicle bobs of the body set)', () => {
    expect(readLayers(CART_BOB)).toEqual([
      [CART_BOB, false, true, true, true],
      [CART_BOB, true, true, false, true],
      [CART_BOB, false, false, false, false],
    ]);
  });

  it('still projects a cast for a bob the twin holds no silhouette for', () => {
    expect(readLayers(UNSHADOWED_BOB)).toEqual([
      [UNSHADOWED_BOB, false, true, true, true],
      [UNSHADOWED_BOB, false, false, false, false],
    ]);
  });

  it('keeps the head overlay above the body, with both silhouettes still at the bottom', () => {
    const head: SpriteLayer = { source: headSource, atlas: bodyAtlas };
    const layers = resolveLayers(sheetAt(WALK_BOB, [head]), settler, 0) ?? [];
    expect(
      layers.map((l) => [
        l.source === shadowSource,
        l.source === bodySource,
        l.cast ?? false,
        l.head ?? false,
      ]),
    ).toEqual([
      [false, true, true, false],
      [true, false, false, false],
      [false, true, false, false],
      [false, false, false, true],
    ]);
  });

  /** A head overlay atlas whose frame starts `above` px over the 10 px body frame's own top row. */
  const headAtlas = (above: number): SpriteAtlas => ({
    width: 64,
    height: 10,
    frames: new Map([[WALK_BOB, { x: WALK_BOB, y: 0, width: 10, height: 10, offsetX: 0, offsetY: -above }]]),
  });
  /** `[cast, castRows, head]` per resolved layer, for a character wearing that head overlay. */
  const readHeadCast = (above: number) =>
    (
      resolveLayers(sheetAt(WALK_BOB, [{ source: headSource, atlas: headAtlas(above) }]), settler, 0) ?? []
    ).map((l) => [l.cast ?? false, l.castRows ?? null, l.head ?? false]);

  it('casts the head overlay as well, cropped to the rows clear of the body frame', () => {
    // The head starts 8 px above the body frame's top row, so its bottom 2 rows project onto ground the
    // body's own cast already darkens and are dropped.
    expect(readHeadCast(8)).toEqual([
      [true, null, false],
      [true, 8, false],
      [false, null, false],
      [false, null, false],
      [false, null, true],
    ]);
  });

  it('casts the whole head frame when it clears the body frame entirely', () => {
    expect(readHeadCast(20)).toEqual([
      [true, null, false],
      [true, 10, false],
      [false, null, false],
      [false, null, false],
      [false, null, true],
    ]);
  });

  it('casts no head at all when the head frame starts inside the body frame', () => {
    expect(readHeadCast(0)).toEqual([
      [true, null, false],
      [false, null, false],
      [false, null, false],
      [false, null, true],
    ]);
  });
});

describe('resolveLayers - wildlife species resolution', () => {
  const animalSource = {} as TextureSource;
  const humanSource = {} as TextureSource;
  const ANIMAL_BOB = 5;
  const HUMAN_BOB = 7;
  const animalAtlas: SpriteAtlas = { width: 64, height: 10, frames: new Map([frame(ANIMAL_BOB)]) };
  const animalShadow = { source: shadowSource, atlas: animalAtlas };
  const humanAtlas: SpriteAtlas = { width: 64, height: 10, frames: new Map([frame(HUMAN_BOB)]) };
  const BOUND_TRIBE = 8;
  const UNBOUND_TRIBE = 35;
  const HUMAN_TRIBE = 1;
  const sheet: SpriteSheet = {
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: { settler: 1, resource: 1, building: 1 },
    characters: {
      byJob: {},
      default: { body: { source: humanSource, atlas: humanAtlas }, binding: { idle: HUMAN_BOB } },
      animals: {
        byTribe: {
          [BOUND_TRIBE]: {
            body: { source: animalSource, atlas: animalAtlas, shadow: animalShadow },
            binding: { idle: ANIMAL_BOB },
          },
        },
        tribes: new Set([BOUND_TRIBE, UNBOUND_TRIBE]),
      },
    },
  };
  const settler = (tribe: number): DrawItem => ({ kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, tribe });

  it('draws a bound animal tribe as its cast, its silhouette and the species body', () => {
    const layers = resolveLayers(sheet, settler(BOUND_TRIBE), 0) ?? [];
    expect(layers.map((l) => [l.frame.x, l.source === shadowSource, l.shadow ?? false])).toEqual([
      [ANIMAL_BOB, false, true],
      [ANIMAL_BOB, true, true],
      [ANIMAL_BOB, false, false],
    ]);
  });

  it('draws a listed-but-unbound animal tribe as nothing, never the human default', () => {
    expect(resolveLayers(sheet, settler(UNBOUND_TRIBE), 0)).toEqual([]);
  });

  it('anchors floating casts to each body frame without changing a shared land look', () => {
    const body = {
      source: animalSource,
      atlas: { ...animalAtlas, frames: new Map([frame(5), [6, { ...frame(6)[1], offsetY: -18 }]]) },
    };
    const land = { body, binding: { idle: 5, moving: 6 }, scale: 2 };
    const floating: SpriteSheet = {
      ...sheet,
      characters: {
        default: land,
        byJob: {},
        animals: {
          tribes: new Set([BOUND_TRIBE]),
          byTribe: { [BOUND_TRIBE]: { ...land, castAnchor: 'body-bottom' } },
        },
      },
    };
    const swimming = { ...settler(BOUND_TRIBE), state: 'moving' as const };
    const layers = resolveLayers(floating, swimming, 0);
    expect(layers?.find((layer) => layer.cast)?.castOriginY).toBe(-16);
    expect(
      resolveLayers(floating, { ...swimming, tribe: HUMAN_TRIBE }, 0)?.find((layer) => layer.cast)
        ?.castOriginY,
    ).toBeUndefined();
    expect(resolveLayers(floating, swimming, 0)?.[0]).toBe(layers?.[0]);
    expect(resolveLayers(floating, settler(BOUND_TRIBE), 0)?.find((layer) => layer.cast)?.castOriginY).toBe(
      20,
    );
    expect(layers?.find((layer) => !layer.shadow)?.frame.offsetY).toBe(-18);
  });

  it('selects a stable wildlife walk variant per animal while preserving its idle', () => {
    const body = {
      source: animalSource,
      atlas: { ...animalAtlas, frames: new Map([frame(5), frame(6), frame(7)]) },
    };
    const binding = { idle: 5, moving: 6 };
    const withVariants: SpriteSheet = {
      ...sheet,
      characters: {
        default: { body, binding },
        byJob: {},
        animals: {
          tribes: new Set([BOUND_TRIBE]),
          byTribe: {
            [BOUND_TRIBE]: {
              body,
              binding,
              variants: [
                { body, binding },
                { body, binding: { ...binding, moving: 7 } },
              ],
            },
          },
        },
      },
    };
    for (const tick of [0, 13, 100]) {
      for (const ref of [2, 3, 4, 5]) {
        const item = { ...settler(BOUND_TRIBE), ref };
        const bob = (state: 'idle' | 'moving') =>
          resolveLayers(withVariants, { ...item, state }, tick)
            ?.filter((layer) => layer.shadow !== true)
            .map((layer) => layer.frame.x);
        expect(bob('moving')).toEqual([ref % 2 === 0 ? 6 : 7]);
        expect(bob('idle')).toEqual([5]);
      }
    }
  });

  it('keeps a human tribe on the character path, atlas size riding for the paletted mesh', () => {
    const layers = resolveLayers(sheet, settler(HUMAN_TRIBE), 0) ?? [];
    expect(layers.map((l) => [l.frame.x, l.source === humanSource, l.cast ?? false, l.atlasW])).toEqual([
      [HUMAN_BOB, true, true, undefined],
      [HUMAN_BOB, true, false, 64],
    ]);
  });

  it('marks only the head overlay as the head layer (it reads the LUT head row, not the team row)', () => {
    const headSource = {} as TextureSource;
    const withHead: SpriteSheet = {
      ...sheet,
      characters: {
        byJob: {},
        default: {
          body: { source: humanSource, atlas: humanAtlas },
          heads: [{ source: headSource, atlas: humanAtlas }],
          binding: { idle: HUMAN_BOB },
        },
      },
    };
    const layers = resolveLayers(withHead, settler(HUMAN_TRIBE), 0) ?? [];
    expect(layers.map((l) => [l.source === headSource, l.head ?? false])).toEqual([
      [false, false],
      [false, false],
      [true, true],
    ]);
  });
});

describe('resolveLayers - the per-tribe civilization looks', () => {
  const vikingSource = {} as TextureSource;
  const frankSource = {} as TextureSource;
  const VIKING_BOB = 3;
  const FRANK_BOB = 4;
  const vikingAtlas: SpriteAtlas = { width: 64, height: 10, frames: new Map([frame(VIKING_BOB)]) };
  const frankAtlas: SpriteAtlas = { width: 64, height: 10, frames: new Map([frame(FRANK_BOB)]) };
  const VIKING = 1;
  const FRANK = 2;
  const EGYPT = 7;
  const viking = { body: { source: vikingSource, atlas: vikingAtlas }, binding: { idle: VIKING_BOB } };
  const frank = { body: { source: frankSource, atlas: frankAtlas }, binding: { idle: FRANK_BOB } };
  const sheet: SpriteSheet = {
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: { settler: 1, resource: 1, building: 1 },
    characters: {
      byJob: {},
      default: viking,
      byTribe: { [VIKING]: { byJob: {}, default: viking }, [FRANK]: { byJob: {}, default: frank } },
    },
  };
  const settler = (tribe?: number): DrawItem => ({
    kind: 'settler',
    ref: 1,
    x: 0,
    y: 0,
    depth: 0,
    ...(tribe !== undefined ? { tribe } : {}),
  });

  /** The body bob each table resolves to; the leading cast layer repeats that same frame. */
  const bodyBob = (tribe?: number) =>
    (resolveLayers(sheet, settler(tribe), 0) ?? []).filter((l) => l.cast !== true).map((l) => l.frame.x);

  it('draws a settler from its own civilization table', () => {
    expect(bodyBob(FRANK)).toEqual([FRANK_BOB]);
    expect(bodyBob(VIKING)).toEqual([VIKING_BOB]);
  });

  it('falls back to the base table for a tribe whose looks were never loaded', () => {
    expect(bodyBob(EGYPT)).toEqual([VIKING_BOB]);
    expect(bodyBob()).toEqual([VIKING_BOB]);
  });
});

describe('resolveLayers - cast shadows draw under the body from the atlas shadow twin', () => {
  const atlas: SpriteAtlas = {
    width: 100,
    height: 10,
    frames: new Map([frame(60), frame(70), frame(85)]),
  };
  // The shadow twin holds a silhouette at the finished bob (70) only, so bob 85 casts none.
  const shadowAtlas: SpriteAtlas = { width: 100, height: 10, frames: new Map([frame(70)]) };
  const shadow = { source: shadowSource, atlas: shadowAtlas };
  const HOUSE_LOOK = 13;
  const OTHER_LOOK = 14;
  const building = lookBinding(
    {
      // The scaffold stage (60) is not any look's finished bob, so the timeless crop-reveal draws it.
      [HOUSE_LOOK]: {
        body: { layer: 'houses', bob: 70 },
        construction: [[{ layer: 'houses', bob: 60, fromPct: 0, toPct: 60 }]],
      },
      [OTHER_LOOK]: { body: { layer: 'houses', bob: 85 } },
    },
    { default: 70 },
  );
  const sheet: SpriteSheet = {
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: { settler: 1, resource: 1, building },
    families: { houses: { source, atlas, shadow } },
  };
  const finished: DrawItem = { kind: 'building', ref: 1, x: 0, y: 0, depth: 0, typeId: 13, look: HOUSE_LOOK };

  it('prepends the same-id shadow frame, bounds-exempt, under a finished building body', () => {
    const layers = oneStripEach(resolveLayers(sheet, finished, 0));
    // The ground's shade goes under the cast shadow, the cover over the body.
    expect(
      layers.map((l) => [
        l.frame.x,
        l.source === shadowSource,
        l.boundsExempt ?? false,
        l.groundFoot ?? null,
      ]),
    ).toEqual([
      [70, false, true, 'shade'],
      [70, true, true, null],
      [70, false, false, 'body'],
      [70, false, true, 'cover'],
    ]);
  });

  it('draws only the body when the shadow twin has no frame at the bob id', () => {
    const noShadowBob: DrawItem = { ...finished, typeId: 14, look: OTHER_LOOK };
    const layers = withoutGroundOverlays(resolveLayers(sheet, noShadowBob, 0));
    expect(layers.map((l) => [l.frame.x, l.source === shadowSource])).toEqual([[85, false]]);
  });

  it("draws no twin silhouette under a site's stages, whose shadows are bobs of their own", () => {
    const site: DrawItem = { ...finished, builtPct: 30 };
    const layers = drawnStages(resolveLayers(sheet, site, 0));
    expect(layers.map((l) => [l.frame.x, l.source === shadowSource])).toEqual([[60, false]]);
  });

  it('prepends the shadow on a per-kind layer draw (the tree/resource path)', () => {
    const treeSheet: SpriteSheet = {
      source,
      atlas: { width: 0, height: 0, frames: new Map() },
      bindings: { settler: 1, resource: 70, building: 1 },
      kindLayers: { resource: { source, atlas, shadow } },
    };
    const tree: DrawItem = { kind: 'resource', ref: 1, x: 0, y: 0, depth: 0 };
    const layers = resolveLayers(treeSheet, tree, 0) ?? [];
    expect(layers.map((l) => [l.frame.x, l.source === shadowSource, l.boundsExempt ?? false])).toEqual([
      [70, true, true],
      [70, false, false],
    ]);
  });

  it('prepends the pile shadow on a stockpile heap (the `ls_goods_s` silhouettes)', () => {
    const stockSheet: SpriteSheet = {
      source,
      atlas: { width: 0, height: 0, frames: new Map() },
      bindings: {
        settler: 1,
        resource: 1,
        building: 1,
        // The wood heap's bob 70 has a silhouette in the shadow twin; the flag bob (85) casts none.
        stockpile: {
          byGood: { 5: [{ layer: 'goods', bob: 70 }] },
          flag: [{ layer: 'goods', bob: 85 }],
          default: 0,
        },
      },
      families: { goods: { source, atlas, shadow } },
    };
    const pile: DrawItem = { kind: 'stockpile', ref: 1, x: 0, y: 0, depth: 0, goodType: 5, fill: 1 };
    const layers = resolveLayers(stockSheet, pile, 0) ?? [];
    expect(layers.map((l) => [l.frame.x, l.source === shadowSource, l.boundsExempt ?? false])).toEqual([
      [70, true, true],
      [70, false, false],
    ]);
    const empty: DrawItem = { kind: 'stockpile', ref: 2, x: 0, y: 0, depth: 0 };
    const flagLayers = resolveLayers(stockSheet, empty, 0) ?? [];
    expect(flagLayers.map((l) => [l.frame.x, l.source === shadowSource])).toEqual([[85, false]]);
  });
});

describe('complete character appearances', () => {
  const first = {} as TextureSource;
  const second = {} as TextureSource;
  const atlas: SpriteAtlas = { width: 64, height: 10, frames: new Map([frame(1), frame(2)]) };
  const body = { source: first, atlas };
  const sheet: SpriteSheet = {
    source,
    atlas,
    bindings: { settler: 1, resource: 1, building: 1 },
    characters: {
      byJob: {},
      default: {
        body,
        variants: [
          { body, binding: { idle: 1, moving: 1 }, scale: 0.75 },
          { body: { source: second, atlas }, binding: { idle: 1, moving: 2 }, scale: 0.5 },
        ],
        scale: 0.5,
        binding: { idle: 1, moving: 2 },
      },
    },
  };
  const item: DrawItem = { kind: 'settler', ref: 3, x: 0, y: 0, depth: 0, state: 'idle' };
  it('keeps the same appearance through state and animation clock changes', () => {
    expect(resolveLayers(sheet, item, 0)?.[0]?.source).toBe(second);
    const moving = resolveLayers(sheet, { ...item, state: 'moving' }, 30)?.[0];
    expect(moving?.source).toBe(second);
    expect(moving?.frame.x).toBe(2);
    expect(moving?.scale).toBe(0.5);
    const other = resolveLayers(sheet, { ...item, ref: 4, state: 'moving' }, 0)?.[0];
    expect(other?.source).toBe(first);
    expect(other?.frame.x).toBe(1);
    expect(other?.scale).toBe(0.75);
  });
});

describe('resolveLayers - one scale rule for every settler path', () => {
  const KIND_SCALE = 2;
  const OWN_SCALE = 0.5;
  const BOB = 1;
  const WALK_START = 10;
  const WALK_FRAMES = 4;
  const atlas: SpriteAtlas = {
    width: 64,
    height: 10,
    frames: new Map([frame(BOB), ...Array.from({ length: WALK_FRAMES }, (_, i) => frame(WALK_START + i))]),
  };
  const body = { source, atlas };
  const bare: SpriteSheet = {
    source,
    atlas,
    bindings: { settler: BOB, resource: BOB, building: BOB },
    kindScales: { settler: KIND_SCALE },
  };
  const idle: DrawItem = { kind: 'settler', ref: 1, x: 0, y: 0, depth: 0, state: 'idle' };
  const scales = (sheet: SpriteSheet) => resolveLayers(sheet, idle, 0)?.map((l) => l.scale);

  it('draws a character with no scale of its own at the settler kind scale, its cast included', () => {
    const sheet = { ...bare, characters: { byJob: {}, default: { body, binding: { idle: BOB } } } };
    expect(scales(sheet)).toEqual([KIND_SCALE, KIND_SCALE]);
  });

  it('lets the scale authored with a character win over the kind scale', () => {
    const sheet = {
      ...bare,
      characters: { byJob: {}, default: { body, binding: { idle: BOB }, scale: OWN_SCALE } },
    };
    expect(scales(sheet)).toEqual([OWN_SCALE, OWN_SCALE]);
  });

  it('draws the shared body atlas at the kind scale too', () => {
    expect(scales(bare)).toEqual([KIND_SCALE]);
  });

  it('steps the shared body walk on the gait clock, as a character does', () => {
    const moving = { start: WALK_START, dirs: 1, stride: WALK_FRAMES };
    const sheet = { ...bare, bindings: { ...bare.bindings, settler: { idle: BOB, moving } } };
    const walker: DrawItem = { ...idle, state: 'moving', facing: 0 };
    const FREE_TICK = 0;
    const GAIT_CLOCK = 3;
    expect(resolveLayers(sheet, walker, FREE_TICK, GAIT_CLOCK)?.[0]?.frame.x).toBe(WALK_START + GAIT_CLOCK);
  });
});

describe('resolvesWithoutClock - the layers it vouches for read no clock', () => {
  const FLAG_BOB = 80;
  const WAVED_FLAG_BOB = 81;
  const atlas: SpriteAtlas = {
    width: 100,
    height: 10,
    frames: new Map([frame(70), frame(FLAG_BOB), frame(WAVED_FLAG_BOB)]),
  };
  const sheet: SpriteSheet = {
    source,
    atlas: { width: 0, height: 0, frames: new Map() },
    bindings: {
      settler: 1,
      resource: 70,
      building: 1,
      stockpile: {
        byGood: { 5: [{ layer: 'goods', bob: 70 }] },
        flag: [
          { layer: 'goods', bob: FLAG_BOB },
          { layer: 'goods', bob: WAVED_FLAG_BOB },
        ],
        default: 0,
      },
    },
    kindLayers: { resource: { source, atlas } },
    families: { goods: { source, atlas } },
  };
  const LATER_TICK = 997;
  const pile: DrawItem = { kind: 'stockpile', ref: 1, x: 0, y: 0, depth: 0, goodType: 5, fill: 1 };
  const tree: DrawItem = { kind: 'resource', ref: 2, x: 0, y: 0, depth: 0 };
  const flag: DrawItem = { kind: 'stockpile', ref: 3, x: 0, y: 0, depth: 0 };

  it('vouches for a goods pile and a tree, which resolve the same layers at any tick', () => {
    for (const item of [pile, tree]) {
      expect(resolvesWithoutClock(item)).toBe(true);
      expect(resolveLayers(sheet, item, LATER_TICK, LATER_TICK, LATER_TICK)).toEqual(
        resolveLayers(sheet, item, 0),
      );
    }
  });

  it('leaves out the delivery flag, which waves with the clock', () => {
    expect(resolvesWithoutClock(flag)).toBe(false);
  });
});
