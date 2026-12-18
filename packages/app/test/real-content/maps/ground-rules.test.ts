import { groundRules, TILING_BLOCKS } from '@open-northland/editor/terrain';
import { materialTable } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type GroundPlayRows, groundPlays } from '../../../../editor-ui/src/stages/terrain/ground-play.js';
import { groundViewUnderTest, hasRealIr, rawIrUnderTest, transitionRecordsUnderTest } from '../helpers.js';

/** The cells a side over which a tile is read: longer than any tile's period (15 rows at most). */
const SAMPLED_SIDE = 32;

describe.runIf(hasRealIr())('ground rules of the content', () => {
  it('give „Podłoże” 31 land materials and void, „Woda” four waters, and no tool the house and road grounds', () => {
    const { materials } = groundRules(groundViewUnderTest(), transitionRecordsUnderTest());
    const paintedBy = (tool: string | null) =>
      materials.filter((material) => material.tool === tool).map(({ name }) => name);
    expect(paintedBy('ground')).toHaveLength(32);
    expect(paintedBy('ground')).toEqual(expect.arrayContaining(['mountain all', 'sand']));
    expect(materials.at(-1)).toEqual({ name: 'misc', tool: 'ground' });
    expect(paintedBy('water').sort()).toEqual(['water 2x2', 'water all', 'water bright', 'water shallow']);
    // The ground the game lays under a house and a road itself: valid in a map and kept, written by no tool.
    expect(paintedBy(null).sort()).toEqual(['house all', 'road all']);
  });

  it('tell what the game does with the grounds the shipped maps hold beyond the block sets', () => {
    const rules = groundRules(groundViewUnderTest(), transitionRecordsUnderTest());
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
    const names = groundRules(groundViewUnderTest(), transitionRecordsUnderTest()).materials.map(
      ({ name }) => name,
    );
    expect(Object.keys(TILING_BLOCKS).filter((name) => !names.includes(name))).toEqual([]);
  });

  it('lay the first block alone only where the blocks are the pages of grounds of their own', () => {
    const view = groundViewUnderTest();
    const rules = groundRules(view, transitionRecordsUnderTest());
    const table = materialTable(view);
    const blockOf = (name: string) => / (\d\d) \d\d \d\d(?: [a-z])?$/.exec(name)?.[1];
    const blocks = (names: Iterable<string>) =>
      new Set([...names].flatMap((name) => blockOf(name) ?? [])).size;
    const reduced = rules.materials.flatMap(({ name }, rank) => {
      const own = view.patterns.flatMap(({ editName }) =>
        editName !== undefined && table.materialOf(editName) === rank ? [editName] : [],
      );
      const laid = new Set<string>();
      for (let row = 0; row < SAMPLED_SIDE; row++)
        for (let column = 0; column < SAMPLED_SIDE; column++) laid.add(rules.patternAt(rank, column, row));
      return blocks(own) > 1 && blocks(laid) === 1 ? [name] : [];
    });
    expect(reduced).toEqual(['desertBrown 3x3']);
  });
});
