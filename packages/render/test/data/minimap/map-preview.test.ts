import { describe, expect, it } from 'vitest';
import {
  averagePatternColour,
  cellColoursFromGround,
  dominantGroupColour,
  MINIMAP_CELL_UNRESOLVED,
  terrainWorldBounds,
  writeCellColoursInBox,
} from '../../../src/data/minimap/map-preview.js';
import { TILE_HALF_H, TILE_HALF_W, tileToScreen } from '../../../src/data/projection/index.js';

describe('terrainWorldBounds', () => {
  it('covers every cell diamond, including the odd-row half-cell stagger', () => {
    const bounds = terrainWorldBounds(4, 4);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const center = tileToScreen(col, row);
        expect(center.x - TILE_HALF_W).toBeGreaterThanOrEqual(bounds.minX);
        expect(center.x + TILE_HALF_W).toBeLessThanOrEqual(bounds.minX + bounds.width);
        expect(center.y - TILE_HALF_H).toBeGreaterThanOrEqual(bounds.minY);
        expect(center.y + TILE_HALF_H).toBeLessThanOrEqual(bounds.minY + bounds.height);
      }
    }
  });
});

describe('minimap ground-lane colours', () => {
  it('averages a page rect skipping transparent texels', () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255, 9, 9, 9, 0, 9, 9, 9, 0]);
    expect(averagePatternColour(rgba, 2, 2, { x: 0, y: 0, w: 2, h: 2 })).toBe((128 << 16) | (0 << 8) | 128);
  });

  it('returns undefined for an all-transparent or out-of-bounds rect', () => {
    const rgba = new Uint8ClampedArray([9, 9, 9, 0]);
    expect(averagePatternColour(rgba, 1, 1, { x: 0, y: 0, w: 1, h: 1 })).toBeUndefined();
    expect(averagePatternColour(rgba, 1, 1, { x: 5, y: 5, w: 2, h: 2 })).toBeUndefined();
  });

  it('mixes the two triangle patterns per cell and marks unresolved cells', () => {
    const ground = { patterns: ['water', 'grass', 'missing'], a: [0, 2], b: [1, 2] };
    const colour = (index: number): number | undefined => [0x000080, 0x008000, undefined][index];
    const cells = cellColoursFromGround(ground, 2, colour);
    expect(cells[0]).toBe((0 << 16) | (0x40 << 8) | 0x40);
    expect(cells[1]).toBe(MINIMAP_CELL_UNRESOLVED);
  });

  it('falls back to the single resolved triangle when the other pattern is unknown', () => {
    const ground = { patterns: ['water', 'missing'], a: [0], b: [1] };
    const cells = cellColoursFromGround(ground, 1, (index) => (index === 0 ? 0x123456 : undefined));
    expect(cells[0]).toBe(0x123456);
  });

  it('rewrites an edited box as a whole join of the edited lanes would, clipped to the map', () => {
    const width = 5;
    const height = 3;
    const ground = {
      patterns: ['grass', 'water'],
      a: new Array<number>(width * height).fill(0),
      b: new Array<number>(width * height).fill(0),
    };
    const colours = [0x008000, 0x000080, 0x808000];
    const colour = (index: number): number | undefined => colours[index];
    const cells = cellColoursFromGround(ground, width * height, colour);
    // Water in the last column of the middle row and a newly named ground in the first cell of the
    // last row; the box covers the first edit and reaches past the right edge, not the second.
    ground.patterns.push('sand');
    ground.a[2 * width - 1] = 1;
    ground.b[2 * width - 1] = 1;
    ground.a[2 * width] = 2;
    writeCellColoursInBox(
      ground,
      width,
      { minCol: width - 2, maxCol: width + 1, minRow: 1, maxRow: 1 },
      colour,
      cells,
    );
    const expected = new Array<number>(width * height).fill(0x008000);
    expected[2 * width - 1] = 0x000080;
    expect([...cells]).toEqual(expected);
    writeCellColoursInBox(ground, width, { minCol: 0, maxCol: 0, minRow: 2, maxRow: 2 }, colour, cells);
    expect([...cells]).toEqual([...cellColoursFromGround(ground, width * height, colour)]);
  });
});

describe('dominantGroupColour', () => {
  it('means the colours of the group most triangles hold, past patterns without a colour or group', () => {
    // Two snow patterns outnumber the frame and the meadow; the frame has no group and the unread
    // pattern no colour.
    const ground = {
      patterns: ['frame', 'snow 1', 'snow 2', 'meadow', 'unread'],
      a: [0, 0, 0, 1, 2, 3, 4, 4],
      b: [0, 0, 1, 2, 2, 3, 4, 4],
    };
    const colours = [0x101010, 0xf0f0f0, 0xe0e0e0, 0x008000, undefined];
    const groups = [undefined, 1, 1, 2, 1];
    const colour = dominantGroupColour(
      ground,
      (index) => colours[index],
      (index) => groups[index],
    );
    // Two triangles of snow 1 and three of snow 2.
    const snow = Math.round((2 * 0xf0 + 3 * 0xe0) / 5);
    expect(colour).toBe((snow << 16) | (snow << 8) | snow);
    expect(
      dominantGroupColour(
        ground,
        () => undefined,
        () => 1,
      ),
    ).toBeUndefined();
  });
});
