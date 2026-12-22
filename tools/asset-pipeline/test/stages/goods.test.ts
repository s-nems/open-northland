import { describe, expect, it } from 'vitest';
import { resolveGoodIcons } from '../../src/stages/goods/index.js';

/**
 * The good→icon join rule ({@link resolveGoodIcons}): a good's store icon is the state-1 (smallest) bob of
 * the `[GfxLandscape]` "good pile" record whose `logicType` equals the good's `landscapeType`, recoloured
 * through that record's palette; its `fillFrames` are that record's per-state bobs ordered fewest→most (the
 * on-map heap grows through them). Exercised on hand-built fixtures so the join is pinned without game data.
 */
describe('resolveGoodIcons', () => {
  const pile = (
    logicType: number,
    paletteName: string,
    states: readonly [state: number, bob: number][],
    overrides: { editGroups?: string[]; bmd?: string } = {},
  ) => ({
    logicType,
    editGroups: overrides.editGroups ?? ['goods all', 'good piles all'],
    bmd: overrides.bmd ?? 'data/engine2d/bin/bobs/ls_goods.bmd',
    paletteName,
    frames: states.map(([state, bob]) => ({ state, bobIds: [bob] })),
  });

  it('binds a good to its state-1 icon + all growth-state fillFrames (fewest→most) by landscapeType↔logicType', () => {
    const goods = [{ id: 'wood', landscapeType: 7 }];
    // States out of order + a larger pile first: the join must pick state 1 for the icon, and order the
    // fillFrames by ASCENDING state (fewest→most units), not by the file-first frame.
    const gfx = [
      pile(7, 'goods_wood', [
        [5, 84],
        [1, 40],
        [3, 82],
      ]),
    ];
    expect(resolveGoodIcons(goods, gfx)).toEqual({
      wood: { frame: 40, palette: 'goods_wood', fillFrames: [40, 82, 84] },
    });
  });

  it('falls back to a `goods all` item record for a good with no `good piles all` pile (potions/amulets)', () => {
    // A potion has only a `goods all` bottle record (no dedicated pile) - the fallback must recover it.
    const goods = [{ id: 'potion_heal_small', landscapeType: 71 }];
    const gfx = [
      pile(
        71,
        'goods_leather',
        [
          [1, 125],
          [3, 127],
          [5, 129],
        ],
        { editGroups: ['goods all'] },
      ),
    ];
    expect(resolveGoodIcons(goods, gfx)).toEqual({
      potion_heal_small: { frame: 125, palette: 'goods_leather', fillFrames: [125, 127, 129] },
    });
  });

  it('prefers a `good piles all` pile over a `goods all` item at the same logicType (bound goods unmoved)', () => {
    const goods = [{ id: 'wood', landscapeType: 7 }];
    const gfx = [
      pile(7, 'goods_item', [[1, 200]], { editGroups: ['goods all'] }), // the broader item record
      pile(7, 'goods_wood', [[1, 40]], { editGroups: ['goods all', 'good piles all'] }), // the pile - wins
    ];
    expect(resolveGoodIcons(goods, gfx)).toEqual({
      wood: { frame: 40, palette: 'goods_wood', fillFrames: [40] },
    });
  });
});
