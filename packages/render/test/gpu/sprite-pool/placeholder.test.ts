import { Graphics, GraphicsContext } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import {
  drawPlaceholder,
  placeholderBounds,
  SNOWBALL_MUNITION,
} from '../../../src/gpu/sprite-pool/placeholder.js';

describe('projectile placeholder', () => {
  it('draws the artless snowball munition as a round snowball rather than the arrow marker', () => {
    const circle = vi.spyOn(GraphicsContext.prototype, 'circle');
    try {
      drawPlaceholder(new Graphics(), 'projectile', SNOWBALL_MUNITION);
      expect(circle).toHaveBeenCalled();
      expect(placeholderBounds('projectile').maxX).toBeGreaterThan(0);

      circle.mockClear();
      drawPlaceholder(new Graphics(), 'projectile', 1);
      expect(circle).not.toHaveBeenCalled();
    } finally {
      circle.mockRestore();
    }
  });
});
