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

/** The key of the block in block column `column` and block row `row` of a material's blocks. */
const blockKey = (column: number, row: number) => `${column} ${row}`;

/** The block a material lays alone where its blocks are grounds of their own: the one its tile starts with. */
const FIRST_BLOCK = blockKey(0, 0);

/** The block of a block pattern's name among its material's blocks. */
function blockOf(name: string): string | undefined {
  const place = blockPlace(name);
  return place === undefined ? undefined : blockKey(place.blockColumn, place.blockRow);
}

/** A material's patterns in content order, each with the texture page it lays (null for none), and
 *  whether every one of them is seamless. */
export interface MaterialPatterns {
  readonly names: readonly string[];
  readonly textures: readonly (string | null)[];
  readonly seamless: boolean;
}

/** The page each block of a material lays, by block; null where a block lays none or more than one. */
function blockPages({ names, textures }: MaterialPatterns): Map<string, string | null> {
  const pages = new Map<string, string | null>();
  names.forEach((name, at) => {
    const block = blockOf(name);
    if (block === undefined) return;
    const texture = textures[at] ?? null;
    const known = pages.get(block);
    pages.set(block, known === undefined || known === texture ? texture : null);
  });
  return pages;
}

/** A one-block material, which lays its page as a ground of its own. */
interface PageGround {
  readonly material: string;
  readonly seamless: boolean;
}

/**
 * The tiles of `materials`, whose patterns are `patterns` by rank. A material whose every block lays
 * the page of a one-block material sets grounds of their own side by side (`desertBrown 3x3`: the
 * pages of `desertBrown a` to `d`), so it lays its first block alone, as that page's material lays it.
 * Observation on the content maps: they paint those grounds with the one-block materials, and 94% of
 * the block cells under the four-block material hold its first block (MAP-GROUND.md).
 */
export function materialTiles(
  materials: readonly string[],
  patterns: readonly MaterialPatterns[],
): PatternTile[] {
  const pages = patterns.map(blockPages);
  const grounds = new Map<string, PageGround>();
  pages.forEach((blocks, rank) => {
    const [page] = blocks.values();
    const material = materials[rank];
    if (blocks.size === 1 && typeof page === 'string' && material !== undefined)
      grounds.set(page, { material, seamless: patterns[rank]?.seamless ?? false });
  });
  return materials.map((material, rank) => {
    const own = patterns[rank] ?? { names: [], textures: [], seamless: false };
    const blocks = pages[rank] ?? new Map<string, string | null>();
    const page = blocks.get(FIRST_BLOCK);
    const ground = page === null || page === undefined ? undefined : grounds.get(page);
    const apart = [...blocks.values()].every((each) => each !== null && grounds.has(each));
    if (ground === undefined || blocks.size === 1 || !apart)
      return patternTile(material, own.names, own.seamless);
    const firstBlock = own.names.filter((name) => (blockOf(name) ?? FIRST_BLOCK) === FIRST_BLOCK);
    // At the period of the page's own material.
    return patternTile(ground.material, firstBlock, ground.seamless);
  });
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
