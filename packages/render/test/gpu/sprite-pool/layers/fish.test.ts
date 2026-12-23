import { describe, expect, it } from 'vitest';
import { fishHeadingIndex } from '../../../../src/gpu/sprite-pool/layers/fish.js';

describe('fish school layers', () => {
  it('maps cardinal velocity to the fish sheet descending directional order', () => {
    expect(fishHeadingIndex(1, 0, 18)).toBe(0);
    expect(fishHeadingIndex(0, 1, 18)).toBe(13);
    expect(fishHeadingIndex(-1, 0, 18)).toBe(9);
    expect(fishHeadingIndex(0, -1, 18)).toBe(4);
  });
});
