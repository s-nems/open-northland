import { describe, expect, it } from 'vitest';
import {
  cellColoursFromGround,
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
