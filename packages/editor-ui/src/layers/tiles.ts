import { Container } from 'pixi.js';
import type { CellGrid, CellRange } from './cells.js';

/** The cells a tile of a tiled part covers across and down. An editor design value: the ground's own
 *  block, so a pan at the farthest zoom draws a strip of a few tiles, not the view again. */
export const TILE_CELLS = 32;

/** What a tile drew, and how it lets go of what it holds. */
export interface DrawnTile {
  readonly view: Container;
  dispose(): void;
}

/**
 * A layer part drawn in tiles of {@link TILE_CELLS} cells: the tiles meeting the range it is asked to
 * cover are drawn once and kept while they stay near it, so a view that moves draws only the tiles it
 * reaches, and an edit draws again only the tiles meeting what it changed.
 */
export interface TiledPart {
  readonly container: Container;
  /** Draw the tiles meeting `wanted` that are not drawn, and let go of those outside `kept`, which holds
   *  `wanted`. */
  cover(wanted: CellRange, kept: CellRange): void;
  /** The tiles meeting `box`, every tile when null, are drawn again at the next cover. */
  invalidate(box: CellRange | null): void;
  dispose(): void;
}

interface TileBox {
  readonly tx0: number;
  readonly tx1: number;
  readonly ty0: number;
  readonly ty1: number;
}

const tilesOf = ({ c0, c1, r0, r1 }: CellRange): TileBox => ({
  tx0: Math.floor(c0 / TILE_CELLS),
  tx1: Math.floor(c1 / TILE_CELLS),
  ty0: Math.floor(r0 / TILE_CELLS),
  ty1: Math.floor(r1 / TILE_CELLS),
});

export function createTiledPart(cells: CellGrid, draw: (range: CellRange) => DrawnTile): TiledPart {
  const container = new Container();
  const across = Math.ceil(cells.width / TILE_CELLS);
  const drawn = new Map<number, DrawnTile>();
  const drop = (key: number): void => {
    const tile = drawn.get(key);
    if (tile === undefined) return;
    container.removeChild(tile.view);
    tile.dispose();
    drawn.delete(key);
  };
  return {
    container,
    cover(wanted, kept) {
      const keep = tilesOf(kept);
      for (const key of [...drawn.keys()]) {
        const tx = key % across;
        const ty = Math.floor(key / across);
        if (tx < keep.tx0 || tx > keep.tx1 || ty < keep.ty0 || ty > keep.ty1) drop(key);
      }
      const want = tilesOf(wanted);
      for (let ty = want.ty0; ty <= want.ty1; ty++) {
        for (let tx = want.tx0; tx <= want.tx1; tx++) {
          const key = ty * across + tx;
          if (drawn.has(key)) continue;
          const c0 = tx * TILE_CELLS;
          const r0 = ty * TILE_CELLS;
          const tile = draw({
            c0,
            c1: Math.min(cells.width, c0 + TILE_CELLS) - 1,
            r0,
            r1: Math.min(cells.height, r0 + TILE_CELLS) - 1,
          });
          container.addChild(tile.view);
          drawn.set(key, tile);
        }
      }
    },
    invalidate(box) {
      if (box === null) {
        for (const key of [...drawn.keys()]) drop(key);
        return;
      }
      const hit = tilesOf(box);
      for (let ty = hit.ty0; ty <= hit.ty1; ty++)
        for (let tx = hit.tx0; tx <= hit.tx1; tx++) drop(ty * across + tx);
    },
    dispose() {
      for (const key of [...drawn.keys()]) drop(key);
      container.destroy({ children: true });
    },
  };
}
