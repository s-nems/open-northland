import type { LandscapeKind } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../../src/content/ir/rows.js';
import { depositUnits, objectMeasure, woodTrees } from '../../../../src/editor/stages/objects/amounts.js';
import type { CatalogueEntry, LevelField } from '../../../../src/editor/stages/objects/catalogue/entries.js';
import { GOOD_MUSHROOM, GOOD_WOOD } from '../../../../src/game/sandbox/ids/economy/goods.js';

/** A landscape entry of the catalogue: its kind of `category` and what its level means. */
function entry(name: string, category: LandscapeKind['category'], level: LevelField): CatalogueEntry {
  return {
    thing: 'landscape',
    kind: {
      name,
      category,
      ground: { anywhere: false, land: true, water: false },
      ownable: false,
      grows: category === 'plants',
      chest: false,
      highest: 6,
      states: 6,
    },
    label: name,
    gameName: null,
    level,
    group: null,
    rarelyPlaced: false,
    size: null,
    bodyCells: 0,
    alike: null,
    drawnAs: null,
    wall: null,
    search: { name: [], graphic: [], category: [] },
  };
}

describe('what the comparison makes of the Obiekty catalogue', () => {
  it('counts a tree felled for wood, the units of a rock and of a deposit by the game’s name of its good, and nothing else', () => {
    const rock = entry('rock 01', 'rocks', { kind: 'amount', good: 'Kamień', goodId: 'stone' });
    const measure = objectMeasure(
      [
        entry('tree 01', 'plants', { kind: 'growth' }),
        entry('mushrooms 01', 'plants', { kind: 'growth' }),
        rock,
        entry('iron 01', 'deposits', { kind: 'amount', good: 'Żelazo', goodId: 'iron' }),
        entry('boulder 01', 'rocks', { kind: 'size' }),
        entry('flowers 01', 'other', { kind: 'fixed' }),
      ],
      new Set(['tree 01']),
    );
    if (rock.thing !== 'landscape') throw new Error('the rock is a landscape kind');
    expect(measure('tree 01', 1, false)).toEqual({ column: 'trees' });
    // A gatherer's plant of „Drzewa” gives no wood.
    expect(measure('mushrooms 01', 1, false)).toBeUndefined();
    expect(measure('rock 01', 3, false)).toEqual({ column: 'stone', units: depositUnits(rock.kind, 3) });
    expect(measure('rock 01', 3, true)).toEqual({ column: 'stone', units: Infinity });
    expect(measure('iron 01', 6, false)).toEqual({
      column: 'deposits',
      good: 'Żelazo',
      units: depositUnits(rock.kind, 6),
    });
    expect(measure('iron 01', 6, true)).toEqual({
      column: 'deposits',
      good: 'Żelazo',
      units: Infinity,
    });
    expect(measure('boulder 01', 1, false)).toBeUndefined();
    expect(measure('flowers 01', 1, false)).toBeUndefined();
  });
});

describe('the trees a woodcutter fells', () => {
  it('are the kinds whose harvest gives wood', () => {
    const ir = {
      landscapeGfx: [
        { index: 1, editName: 'tree 01', logicType: 4 },
        { index: 2, editName: 'mushrooms 01', logicType: 34 },
        { index: 3, editName: 'bush 01', logicType: 8 },
      ],
      gatheringPipeline: [
        { goodId: 'wood', harvest: { gfxIndices: [1] } },
        { goodId: 'mushroom', harvest: { gfxIndices: [2] } },
      ],
    } as unknown as ContentIr;
    const goods = [
      { id: 'wood', typeId: GOOD_WOOD },
      { id: 'mushroom', typeId: GOOD_MUSHROOM },
    ];
    expect(woodTrees(ir, goods)).toEqual(new Set(['tree 01']));
  });
});
