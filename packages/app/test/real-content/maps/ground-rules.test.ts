import { groundRules, TILING_BLOCKS } from '@open-northland/editor/terrain';
import { describe, expect, it } from 'vitest';
import { type GroundPlayRows, groundPlays } from '../../../src/entries/editor/stages/terrain/ground-play.js';
import {
  conversionViewUnderTest,
  hasRealIr,
  rawIrUnderTest,
  transitionRecordsUnderTest,
} from '../helpers.js';

describe.runIf(hasRealIr())('ground rules of the content', () => {
  it('give „Podłoże” 23 land materials and void, „Woda” four waters, and no tool the house and road grounds', () => {
    const { materials } = groundRules(conversionViewUnderTest(), transitionRecordsUnderTest());
    const paintedBy = (tool: string | null) =>
      materials.filter((material) => material.tool === tool).map(({ name }) => name);
    expect(paintedBy('ground')).toHaveLength(24);
    expect(paintedBy('ground')).toEqual(expect.arrayContaining(['mountain all', 'sand']));
    expect(materials.at(-1)).toEqual({ name: 'misc', tool: 'ground' });
    expect(paintedBy('water').sort()).toEqual(['water 2x2', 'water all', 'water bright', 'water shallow']);
    // The ground the game lays under a house and a road itself: valid in a map and kept, written by no tool.
    expect(paintedBy(null).sort()).toEqual(['house all', 'road all']);
  });

  it('tell what the game does with the grounds the shipped maps hold beyond the block sets', () => {
    const rules = groundRules(conversionViewUnderTest(), transitionRecordsUnderTest());
    const plays = groundPlays(rules, rawIrUnderTest() as GroundPlayRows);
    expect(
      ['mountain all', 'sand', 'sand 2x2', 'water all', 'water bright', 'misc'].map((ground) =>
        plays.get(ground),
      ),
    ).toEqual([
      { use: 'walk', plants: false, pace: 'slowest' },
      // Unlike the beach, it grows plants as a meadow does.
      { use: 'build', plants: true, pace: 'usual' },
      { use: 'build', plants: false, pace: 'slower' },
      { use: 'water', plants: false, pace: null },
      { use: 'water', plants: false, pace: null },
      { use: 'void', plants: false, pace: null },
    ]);
  });

  it('name a material of the content in every row of the tiling table', () => {
    const names = groundRules(conversionViewUnderTest(), transitionRecordsUnderTest()).materials.map(
      ({ name }) => name,
    );
    expect(Object.keys(TILING_BLOCKS).filter((name) => !names.includes(name))).toEqual([]);
  });
});
