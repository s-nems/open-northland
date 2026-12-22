import { describe, expect, it } from 'vitest';
import {
  ICE_BLOCK_VARIANTS,
  ICE_FRAME_H,
  ICE_FRAME_W,
  iceBlockAtlas,
} from '../../../src/data/effects/ice-block.js';

const RGBA = 4;
const ALPHA = 3;

describe('ice block', () => {
  it('cuts blocks that leave their corners clear and let the body show through their middle', () => {
    const atlas = iceBlockAtlas();
    const stride = ICE_FRAME_W * ICE_BLOCK_VARIANTS;
    for (let variant = 0; variant < ICE_BLOCK_VARIANTS; variant++) {
      const alphaAt = (x: number, y: number): number =>
        atlas[(y * stride + variant * ICE_FRAME_W + x) * RGBA + ALPHA] ?? 0;
      expect(alphaAt(0, 0)).toBe(0);
      expect(alphaAt(ICE_FRAME_W - 1, 0)).toBe(0);
      const middle = alphaAt(ICE_FRAME_W / 2, ICE_FRAME_H / 2);
      expect(middle).toBeGreaterThan(0);
      expect(middle).toBeLessThan(160);
    }
  });
});
