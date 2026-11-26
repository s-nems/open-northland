import type { AtlasFrame, SpriteLayer, TextureSource } from '@open-northland/render';
import { expect, it, vi } from 'vitest';
import type { ContentIr, LandscapeGfxRow } from '../../../src/content/ir/rows.js';

/** The loader of placement lists over stub atlases: what it keeps of a type from one list to the next. */

const TREES_STEM = 'ls_trees.tree01';
const frameAt = (x: number): AtlasFrame => ({ x, y: 0, width: 4, height: 4, offsetX: 0, offsetY: 0 });
const FRAMES = new Map<number, AtlasFrame>([1, 2].map((bob) => [bob, frameAt(bob)]));
/** Each load of the trees' atlas, by the shadow stem asked with it. */
const loads: (string | undefined)[] = [];

vi.mock('../../../src/content/ir/load.js', async () => {
  class MissingAtlasError extends Error {}
  return {
    MissingAtlasError,
    loadLayer: (stem: string, shadowStem?: string): Promise<SpriteLayer> => {
      if (stem !== TREES_STEM) return Promise.reject(new MissingAtlasError(stem));
      loads.push(shadowStem);
      const atlas = { width: 64, height: 4, frames: FRAMES };
      return Promise.resolve({
        source: {} as TextureSource,
        atlas,
        ...(shadowStem === undefined ? {} : { shadow: { source: {} as TextureSource, atlas } }),
      });
    },
  };
});

vi.resetModules();
const { mapObjectLoader } = await import('../../../src/content/object-gfx/objects.js');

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
const one = (type: string, hx: number) => ({ types: [type], placements: [hx, 4, 0] });

it('draws a type a later list places from the frames it resolved for the first', async () => {
  loads.length = 0;
  const load = mapObjectLoader(IR);
  const [first] = (await load(one('fir', 2))).sprites;
  const [again] = (await load({ types: ['unknown', 'fir'], placements: [6, 4, 1] })).sprites;
  expect(again?.frames).toBe(first?.frames);
  expect(again?.source).toBe(first?.source);
  expect(loads).toEqual([undefined]);
});

it('resolves an atlas anew when a later list first brings it a cast shadow', async () => {
  loads.length = 0;
  const load = mapObjectLoader(IR);
  const [bare] = (await load(one('fir', 2))).sprites;
  expect(bare?.shadow).toBeUndefined();
  await load(one('oak', 3));
  const [shadowed] = (await load(one('fir', 2))).sprites;
  expect(loads).toEqual([undefined, 'ls_trees_s.shadow']);
  expect(shadowed?.shadow?.frames).toHaveLength(1);
  // As one list of both types resolves them.
  const together = (await mapObjectLoader(IR)({ types: ['fir', 'oak'], placements: [2, 4, 0] })).sprites;
  expect(shadowed).toEqual(together[0]);
});

it("picks an atlas's shadow from the types' own records before the records they rest as", async () => {
  loads.length = 0;
  const falling = {
    ...row(3, 'falling', 1),
    frames: [{ state: 1, bobIds: [1, 2] }],
    stageEndTarget: 4,
  };
  const trunk = row(4, 'trunk', 2, { shadowBmd: 'data/engine2d/bin/bobs/ls_trunks_s.bmd' });
  const oak = row(2, 'oak', 2, { shadowBmd: 'data/engine2d/bin/bobs/ls_trees_s.bmd' });
  const load = mapObjectLoader({ landscapeGfx: [falling, trunk, oak] });
  await load({ types: ['falling', 'oak'], placements: [2, 4, 0, 6, 4, 1] });
  expect(loads).toEqual(['ls_trees_s.shadow']);
});
