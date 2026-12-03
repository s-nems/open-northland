/** A block of ground patterns covers this many cells. */
const BLOCK_COLUMNS = 3;
const BLOCK_ROWS = 4;
/** The column number a block row's first pattern carries: a block's rows are numbered along a slant. */
const ROW_FIRST_COLUMN = [0, 1, 1, 2] as const;

/**
 * The end of a block pattern's name: the block's column and row among the material's blocks as one
 * digit each, the column number, the row inside the block, and the letter some sets add
 * (`block mountain 21 03 02`, `block desertStone 00 01 00 o`).
 */
const BLOCK_NAME = / (\d)(\d) (\d\d) (\d\d)(?: [a-z])?$/;

/** The fewest blocks a side a material's tiling repeats over, unless {@link TILING_BLOCKS} names it. */
const LEAST_TILING_BLOCKS = 2;

/**
 * The blocks a side the tiling of a material repeats over where that is not the number of its blocks
 * a side, at least {@link LEAST_TILING_BLOCKS}; the keys are material names of the content.
 * Observation on the content maps: with these periods the tiling gives back 65% of the `plaster 1x1`
 * triangles, 62% of `mud 2x2` and 49% of `desertStone 3x3`, against 2% to 3% with the general period.
 * Approximation: `desertStone oracle` and `desertStone underworld` take the period of
 * `desertStone 3x3`, whose block set they repeat under other textures; they occur on no map that
 * tiles by a rule, so nothing shows their own.
 */
export const TILING_BLOCKS: Readonly<Record<string, number>> = {
  'plaster 1x1': 1,
  'mud 2x2': 4,
  'desertStone 3x3': 4,
  'desertStone oracle': 4,
  'desertStone underworld': 4,
};

/** The patterns a material's triangles take by cell position: `names` repeats every `columns` cells
 *  along a row and every `rows` down, from cell (0, 0). */
export interface PatternTile {
  readonly columns: number;
  readonly rows: number;
  /** Row-major, `columns x rows`. */
  readonly names: readonly string[];
}

/** Where a block pattern sits: its block among the material's, and its cell inside the block. */
interface BlockPlace {
  readonly blockColumn: number;
  readonly blockRow: number;
  readonly column: number;
  readonly row: number;
}

function blockPlace(name: string): BlockPlace | undefined {
  const match = BLOCK_NAME.exec(name);
  if (match === null) return undefined;
  const [blockColumn, blockRow, numbered, row] = match.slice(1).map(Number);
  if (blockColumn === undefined || blockRow === undefined || numbered === undefined || row === undefined)
    return undefined;
  const column = numbered - (ROW_FIRST_COLUMN[row] ?? Number.NaN);
  return column >= 0 && column < BLOCK_COLUMNS ? { blockColumn, blockRow, column, row } : undefined;
}

/**
 * The tile of the material `material`, whose patterns are `names` in content order. Its block
 * patterns fill a period one cell short of whole blocks, so the last block of a period lacks its last
 * column and row; a `seamless` material, whose pages join at every block edge, repeats its blocks
 * whole. A material whose blocks miss a pattern, or that has no block pattern, takes its first
 * pattern everywhere. Observation on the content maps, not the original's rule: 103 of the 179 maps
 * hold the tile's pattern on every triangle of a material with blocks and 49 on under 5%, the
 * campaign maps among them, which tile in patches of their own phases; over all maps 54.72% of those
 * triangles hold it.
 */
export function patternTile(material: string, names: readonly string[], seamless: boolean): PatternTile {
  const [first] = names;
  if (first === undefined) throw new Error(`ground material ${material} has no named pattern`);
  const single: PatternTile = { columns: 1, rows: 1, names: [first] };
  const placed = new Map<string, string>();
  const key = ({ blockColumn, blockRow, column, row }: BlockPlace) =>
    `${blockColumn} ${blockRow} ${column} ${row}`;
  let blockColumns = 0;
  let blockRows = 0;
  for (const name of names) {
    const place = blockPlace(name);
    if (place === undefined) continue;
    if (!placed.has(key(place))) placed.set(key(place), name);
    blockColumns = Math.max(blockColumns, place.blockColumn + 1);
    blockRows = Math.max(blockRows, place.blockRow + 1);
  }
  if (placed.size !== blockColumns * blockRows * BLOCK_COLUMNS * BLOCK_ROWS || placed.size === 0)
    return single;
  const repeat = (blocks: number) => TILING_BLOCKS[material] ?? Math.max(blocks, LEAST_TILING_BLOCKS);
  const columns = seamless ? BLOCK_COLUMNS * blockColumns : BLOCK_COLUMNS * repeat(blockColumns) - 1;
  const rows = seamless ? BLOCK_ROWS * blockRows : BLOCK_ROWS * repeat(blockRows) - 1;
  const tile: string[] = [];
  for (let v = 0; v < rows; v++) {
    for (let u = 0; u < columns; u++) {
      const place = {
        blockColumn: Math.floor(u / BLOCK_COLUMNS) % blockColumns,
        blockRow: Math.floor(v / BLOCK_ROWS) % blockRows,
        column: u % BLOCK_COLUMNS,
        row: v % BLOCK_ROWS,
      };
      tile.push(placed.get(key(place)) ?? first);
    }
  }
  return { columns, rows, names: tile };
}
