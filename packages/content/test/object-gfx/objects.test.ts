import { NEUTRAL_TINT } from '@open-northland/data';
import type { AtlasFrame, SpriteLayer, TextureSource } from '@open-northland/render';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ContentIr, LandscapeGfxRow } from '../../src/ir/rows.js';
import { pairedStateFrames, stateIndexForLevel } from '../../src/object-gfx/objects.js';

describe('stateIndexForLevel - the lmlv level → GfxFrames state-list index', () => {
  it('counts levels up from the lowest state onto the highest-first lists', () => {
    // A 3-state tree (full-grown, mid, sapling in file order): level 3 = full-grown, level 1 = sapling.
    expect(stateIndexForLevel(3, 3)).toBe(0);
    expect(stateIndexForLevel(2, 3)).toBe(1);
    expect(stateIndexForLevel(1, 3)).toBe(2);
    // A 5-state deposit: level 5 = the full pile (first list), level 1 = the dregs (last).
    expect(stateIndexForLevel(5, 5)).toBe(0);
    expect(stateIndexForLevel(1, 5)).toBe(4);
  });

  it('falls back to the first (full) list for out-of-range levels, incl. the wall intact sentinel', () => {
    expect(stateIndexForLevel(100, 5)).toBe(0);
    expect(stateIndexForLevel(0, 3)).toBe(0);
    expect(stateIndexForLevel(4, 3)).toBe(0);
  });
});

describe('pairedStateFrames - body/shadow frames stay index-aligned across 0×0 drops', () => {
  const frame = (n: number, w = 10, h = 10): [number, AtlasFrame] => [
    n,
    { x: n, y: 0, width: w, height: h, offsetX: 0, offsetY: 0 },
  ];
  const atlasOf = (
    frames: [number, AtlasFrame][],
  ): { width: number; height: number; frames: Map<number, AtlasFrame> } => ({
    width: 100,
    height: 10,
    frames: new Map(frames),
  });

  it('keeps a later pose paired with ITS shadow when an earlier 0×0 body frame is dropped', () => {
    // Body ids [1, 2, 3]: bob 1 decodes 0×0 (dropped), bob 3 alone casts a shadow. A naive
    // separate-pass resolve would slide bob 3's silhouette under bob 2.
    const layer = {
      atlas: atlasOf([frame(1, 0, 0), frame(2), frame(3)]),
      shadow: { source: {} as never, atlas: atlasOf([frame(3)]) },
    };
    const paired = pairedStateFrames(layer, [1, 2, 3]);
    expect(paired?.frames.map((f) => f.x)).toEqual([2, 3]);
    expect(paired?.shadowFrames.map((s) => s?.x)).toEqual([undefined, 3]);
  });
});

/** The loader of placement lists over stub atlases: what it keeps of a type from one list to the next. */
const TREES_STEM = 'ls_trees.tree01';
const FIRE_STEM = 'ls_trees.fire';
const frameAt = (x: number): AtlasFrame => ({ x, y: 0, width: 4, height: 4, offsetX: 0, offsetY: 0 });
const FRAMES = new Map<number, AtlasFrame>([1, 2].map((bob) => [bob, frameAt(bob)]));
/** Each load of the trees' atlas, by the shadow stem asked with it. */

/** A reddish brown tint. */
const BROWN = 0x604020;

vi.mock('../../src/ir/load.js', async () => {
  class MissingAtlasError extends Error {}
  return {
    MissingAtlasError,
    loadLayer: (stem: string, shadowStem?: string): Promise<SpriteLayer> => {
      if (stem !== TREES_STEM && stem !== FIRE_STEM) return Promise.reject(new MissingAtlasError(stem));
      const atlas = { width: 64, height: 4, frames: FRAMES };
      return Promise.resolve({
        source: {} as TextureSource,
        atlas,
        ...(shadowStem === undefined ? {} : { shadow: { source: {} as TextureSource, atlas } }),
      });
    },
  };
});

const row = (index: number, editName: string, bob: number, extra: Partial<LandscapeGfxRow> = {}) => ({
  index,
  editName,
  logicType: 4,
  bmd: 'data/engine2d/bin/bobs/ls_trees.bmd',
  paletteName: 'tree01',
  frames: [{ state: 1, bobIds: [bob] }],
  ...extra,
});
const IR: ContentIr = {
  landscapeGfx: [row(1, 'fir', 1), row(2, 'oak', 2, { shadowBmd: 'data/engine2d/bin/bobs/ls_trees_s.bmd' })],
};

describe('mapObjectLoader over stub atlases', () => {
  let mapObjectLoader: typeof import('../../src/object-gfx/objects.js').mapObjectLoader;
  let mapObjectLoaders: typeof import('../../src/object-gfx/objects.js').mapObjectLoaders;
  let render: typeof import('@open-northland/render');
  // Modules are shared across a worker's files, so another file's `objects.js` may already be bound to
  // its own `load.js` stub; a fresh import binds this file's.
  beforeAll(async () => {
    vi.resetModules();
    ({ mapObjectLoader, mapObjectLoaders } = await import('../../src/object-gfx/objects.js'));
    render = await import('@open-northland/render');
  });

  it('gives plain decor as rows that draw as the sprites the sprite loader places, the rest as those', async () => {
    const elevation = { maxLift: 1, liftAt: () => 0, liftAtNode: (hx: number, hy: number) => hx / 3 + hy };
    const brightness = { shaded: true, brightnessAt: (col: number, row: number) => 0.8 + col / 7 + row / 11 };
    const standing = row(5, 'pine', 1, { walkBlockAreas: [[1, 0, 0, 1]] });
    const falling = { ...row(3, 'falling', 1), frames: [{ state: 1, bobIds: [1, 2] }], stageEndTarget: 4 };
    const ir: ContentIr = {
      landscapeGfx: [...(IR.landscapeGfx ?? []), standing, falling, row(4, 'trunk', 2)],
    };
    const objects = {
      types: ['fir', 'oak', 'pine', 'falling', 'unknown'],
      placements: [2, 4, 0, 3, 5, 1, 6, 4, 2, 9, 7, 3, 10, 8, 4, 0, 0, 0],
      tints: [BROWN, NEUTRAL_TINT, NEUTRAL_TINT, NEUTRAL_TINT, NEUTRAL_TINT, NEUTRAL_TINT],
    };
    const loaders = mapObjectLoaders(ir, elevation, brightness);
    const { entries } = await loaders.landscape(objects);
    const { byPlacement } = await loaders.sprites(objects);
    const kinds = Array.from(entries, (entry) =>
      entry === undefined ? 'none' : render.isDecorRow(entry) ? 'row' : 'sprite',
    );
    expect(kinds).toEqual(['row', 'row', 'sprite', 'sprite', 'none', 'row']);
    const drawn = Array.from(entries, (entry) =>
      entry === undefined || !render.isDecorRow(entry) ? entry : render.spriteOfRow(entry),
    );
    expect(drawn).toEqual(Array.from(entries, (_, at) => byPlacement.get(at)));
  });

  it('puts out only the flames of a torch stand that a placed fire already burns in', async () => {
    const flame = (x: number) => ({
      kind: 'fire' as const,
      outline: [x - 4, -80, x + 4, -80, x + 4, -72, x - 4, -72],
    });
    const LEFT = -100;
    const RIGHT = 100;
    const ir: ContentIr = {
      landscapeGfx: [row(1, 'stand', 1), row(2, 'fx fire', 2, { paletteName: 'fire' })],
      nightLights: [
        { bmd: 'data/engine2d/bin/bobs/ls_trees.bmd', bobId: 1, openings: [flame(LEFT), flame(RIGHT)] },
      ],
    };
    const lightOf = async (...fires: number[]) => {
      const placements = [20, 40, 0, ...fires.flatMap((hx) => [hx, 36, 1])];
      const { byPlacement } = await mapObjectLoader(ir)({ types: ['stand', 'fx fire'], placements });
      return byPlacement.get(0)?.light;
    };
    // Four half-cell rows over the stand's foot, three columns to a side: the height and the place of a basket.
    const [IN_LEFT, IN_RIGHT, ELSEWHERE] = [17, 23, 40];
    const kept = async (...fires: number[]) => {
      const light = await lightOf(...fires);
      return light === undefined || light === 'fire' ? light : light.sources.map(({ x }) => x);
    };
    expect(await kept()).toEqual([LEFT, RIGHT]);
    expect(await kept(ELSEWHERE)).toEqual([LEFT, RIGHT]);
    expect(await kept(IN_LEFT)).toEqual([RIGHT]);
    expect(await kept(IN_LEFT, IN_RIGHT)).toBeUndefined();
  });

  it('draws a tinted placement in its colour, a neutral one untinted', async () => {
    const { sprites } = await mapObjectLoader(IR)({
      types: ['fir'],
      placements: [2, 4, 0, 6, 4, 0],
      tints: [BROWN, NEUTRAL_TINT],
    });
    expect(sprites.map((sprite) => sprite.tint)).toEqual([BROWN, undefined]);
  });
});
