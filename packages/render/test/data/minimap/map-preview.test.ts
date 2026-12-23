import { describe, expect, it } from 'vitest';
import {
  cellColoursFromGround,
  dominantGroupColour,
  MINIMAP_CELL_UNRESOLVED,
  terrainWorldBounds,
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
  it('mixes the two triangle patterns per cell and marks unresolved cells', () => {
    const ground = { patterns: ['water', 'grass', 'missing'], a: [0, 2], b: [1, 2] };
    const colour = (index: number): number | undefined => [0x000080, 0x008000, undefined][index];
    const cells = cellColoursFromGround(ground, 2, colour);
    expect(cells[0]).toBe((0 << 16) | (0x40 << 8) | 0x40);
    expect(cells[1]).toBe(MINIMAP_CELL_UNRESOLVED);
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
