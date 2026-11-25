import { describe, expect, it } from 'vitest';
import { patternTile } from '../../src/terrain/pattern-tile.js';
import { blockNames } from '../support/ground.js';

/** The names of `tile` at the cells `[column, row]`, as the tile repeats over the map. */
function at(tile: ReturnType<typeof patternTile>, cells: readonly (readonly [number, number])[]) {
  return cells.map(([column, row]) => tile.names[(row % tile.rows) * tile.columns + (column % tile.columns)]);
}

describe('pattern tile', () => {
  it('lays 2 x 2 blocks over 5 columns and 7 rows, numbering a block row’s columns from 0, 1, 1 and 2', () => {
    const tile = patternTile('meadow green', ['meadow 01', ...blockNames('meadow', 2)]);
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

  it('repeats one block as if it were two, three blocks a side as three, and the listed materials their own way', () => {
    const period = (material: string, names: readonly string[]) => {
      const { columns, rows } = patternTile(material, names);
      return [columns, rows];
    };
    expect(period('swamp 1x1', blockNames('swamp', 1))).toEqual([5, 7]);
    expect(period('mountain 3x3', blockNames('mountain', 3))).toEqual([8, 11]);
    expect(period('plaster 1x1', blockNames('plaster', 1))).toEqual([2, 3]);
    expect(period('mud 2x2', blockNames('mud', 2))).toEqual([11, 15]);
    expect(period('desertStone oracle', blockNames('desertStone', 2, ' o'))).toEqual([11, 15]);
    // One block twice along a row: its three columns, then its first two.
    const swamp = patternTile('swamp 1x1', blockNames('swamp', 1));
    expect(
      at(swamp, [
        [2, 0],
        [3, 0],
        [4, 0],
        [5, 0],
      ]),
    ).toEqual([
      'block swamp 00 02 00',
      'block swamp 00 00 00',
      'block swamp 00 01 00',
      'block swamp 00 00 00',
    ]);
    // Four blocks a side over a 2 x 2 set: the set twice, short of its last column.
    const mud = patternTile('mud 2x2', blockNames('mud', 2));
    expect(
      at(mud, [
        [6, 0],
        [9, 8],
        [10, 14],
      ]),
    ).toEqual(['block mud 00 00 00', 'block mud 10 00 00', 'block mud 11 02 02']);
  });

  it('gives the first pattern everywhere to a material without blocks or with a block short of a pattern', () => {
    expect(patternTile('mountain all', ['mountain 01', 'mountain 02'])).toEqual({
      columns: 1,
      rows: 1,
      names: ['mountain 01'],
    });
    const short = blockNames('meadow', 2).slice(1);
    expect(patternTile('meadow green', ['meadow 01', ...short]).names).toEqual(['meadow 01']);
    expect(() => patternTile('meadow green', [])).toThrow(/no named pattern/);
  });
});
