import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { CellRange } from '../../../src/editor/layers/cells.js';
import { createTiledPart, TILE_CELLS } from '../../../src/editor/layers/tiles.js';

const SIDE = 4 * TILE_CELLS;
const cells = { width: SIDE, height: SIDE - TILE_CELLS / 2, liftAt: () => 0 };

/** A tiled part over a map four tiles wide, recording every tile it draws and lets go of. */
function part() {
  const drawn: CellRange[] = [];
  const dropped: CellRange[] = [];
  const tiles = createTiledPart(cells, (range) => {
    drawn.push(range);
    return { view: new Container(), dispose: () => dropped.push(range) };
  });
  return { tiles, drawn, dropped };
}

const range = (c0: number, c1: number, r0: number, r1: number): CellRange => ({ c0, c1, r0, r1 });

describe('a tiled layer part', () => {
  it('draws each tile the view reaches once, the map edge cutting the last, and only new ones on a move', () => {
    const { tiles, drawn, dropped } = part();
    tiles.cover(
      range(0, TILE_CELLS, SIDE - TILE_CELLS, cells.height - 1),
      range(0, SIDE - 1, 0, cells.height - 1),
    );
    expect(drawn).toEqual([
      range(0, TILE_CELLS - 1, 3 * TILE_CELLS, cells.height - 1),
      range(TILE_CELLS, 2 * TILE_CELLS - 1, 3 * TILE_CELLS, cells.height - 1),
    ]);
    tiles.cover(
      range(TILE_CELLS, 2 * TILE_CELLS, SIDE - TILE_CELLS, cells.height - 1),
      range(TILE_CELLS, SIDE - 1, 0, cells.height - 1),
    );
    expect(drawn).toHaveLength(3);
    expect(dropped).toEqual([drawn[0]]);
    expect(tiles.container.children).toHaveLength(2);
  });

  it('draws again only the tiles an edit met, or every tile when it names no box', () => {
    const { tiles, drawn } = part();
    const view = range(0, 2 * TILE_CELLS - 1, 0, TILE_CELLS - 1);
    tiles.cover(view, view);
    tiles.invalidate(range(TILE_CELLS + 1, TILE_CELLS + 2, 3, 4));
    tiles.cover(view, view);
    expect(drawn.slice(2)).toEqual([range(TILE_CELLS, 2 * TILE_CELLS - 1, 0, TILE_CELLS - 1)]);
    tiles.invalidate(null);
    tiles.cover(view, view);
    expect(drawn).toHaveLength(5);
  });
});
