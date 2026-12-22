import { describe, expect, it } from 'vitest';
import { type MaterialPatterns, materialTiles, patternTile } from '../../src/terrain/pattern-tile.js';
import { blockNames, blockPage } from '../support/ground.js';

/** The names of `tile` at the cells `[column, row]`, as the tile repeats over the map. */
function at(tile: ReturnType<typeof patternTile>, cells: readonly (readonly [number, number])[]) {
  return cells.map(([column, row]) => tile.names[(row % tile.rows) * tile.columns + (column % tile.columns)]);
}

describe('pattern tile', () => {
  it('lays the blocks of a seamless ground over all their columns and rows', () => {
    const tile = patternTile('moss 2x2', blockNames('moss', 2), true);
    expect([tile.columns, tile.rows]).toEqual([6, 8]);
    // The second block keeps its last column and row, and the period starts again after them.
    expect(
      at(tile, [
        [5, 7],
        [6, 8],
      ]),
    ).toEqual(['block moss 11 04 03', 'block moss 00 00 00']);
  });

  it('lays 2 x 2 blocks over 5 columns and 7 rows, numbering a block row’s columns from 0, 1, 1 and 2', () => {
    const tile = patternTile('meadow green', ['meadow 01', ...blockNames('meadow', 2)], false);
    expect([tile.columns, tile.rows]).toEqual([5, 7]);
    expect(
      at(tile, [
        [0, 0],
        [2, 0],
        [0, 1], // the second block row starts at column number 1
        [2, 3], // the fourth at 2
        [3, 0], // the second block along the row
        [4, 2], // which lacks its third column: the next cell starts the period again
        [5, 2],
        [0, 4], // the second block down, which lacks its fourth row
        [0, 6],
        [0, 7],
        [4, 6],
      ]),
    ).toEqual([
      'block meadow 00 00 00',
      'block meadow 00 02 00',
      'block meadow 00 01 01',
      'block meadow 00 04 03',
      'block meadow 10 00 00',
      'block meadow 10 02 02',
      'block meadow 00 01 02',
      'block meadow 01 00 00',
      'block meadow 01 01 02',
      'block meadow 00 00 00',
      'block meadow 11 02 02',
    ]);
  });

  it('gives the first pattern everywhere to a material without blocks or with a block short of a pattern', () => {
    expect(patternTile('mountain all', ['mountain 01', 'mountain 02'], false)).toEqual({
      columns: 1,
      rows: 1,
      names: ['mountain 01'],
    });
    const short = blockNames('meadow', 2).slice(1);
    expect(patternTile('meadow green', ['meadow 01', ...short], false).names).toEqual(['meadow 01']);
    expect(() => patternTile('meadow green', [], false)).toThrow(/no named pattern/);
  });

  describe('of a block set whose blocks lay the pages of one-block grounds', () => {
    const one = (material: string, family: string, seamless: boolean): [string, MaterialPatterns] => {
      const names = blockNames(family, 1);
      return [material, { names, textures: names.map(blockPage), seamless }];
    };
    const grounds = [
      one('desert a', 'desert a', true),
      one('desert b', 'desert b', true),
      one('desert c', 'desert c', true),
      one('plaster 1x1', 'plaster', false),
    ];
    const setNames = blockNames('set', 2);
    const blockOf = (name: string) => name.split(' ')[2] ?? '';
    /** The tile of a 2 x 2 set whose patterns lay the pages `pageOf` gives. */
    const setTile = (pageOf: (name: string) => string) =>
      materialTiles(
        ['set 2x2', ...grounds.map(([material]) => material)],
        [
          { names: setNames, textures: setNames.map(pageOf), seamless: false },
          ...grounds.map(([, patterns]) => patterns),
        ],
      )[0];
    /** Pages by block: 00, 10 and 01 lay those of desert a to c, 11 the one `last` names. */
    const byBlock =
      (last: string, first = 'block desert a 00') =>
      (name: string) =>
        ({ '00': first, '10': 'block desert b 00', '01': 'block desert c 00' })[blockOf(name)] ?? last;
    const firstBlock = setNames.filter((name) => blockOf(name) === '00');

    it('lays its first block alone, as the ground of that page lays it', () => {
      // Seamless desert a: the block whole, 3 by 4.
      expect(setTile(byBlock('block plaster 00'))).toEqual(patternTile('desert a', firstBlock, true));
      // Plaster, which repeats over one block a side: 2 by 3.
      expect(setTile(byBlock('block desert a 00', 'block plaster 00'))).toMatchObject({
        columns: 2,
        rows: 3,
      });
    });
  });
});
