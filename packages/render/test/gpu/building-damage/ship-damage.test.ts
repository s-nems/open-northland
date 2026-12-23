import { describe, expect, it } from 'vitest';
import { deckFiresOf } from '../../../src/gpu/building-damage/ship-damage.js';

const W = 100;
const H = 100;
const ALPHA = 3;

/** An RGBA frame whose `[x0, x1)` columns are drawn on the given row spans. */
function frame(spans: readonly (readonly [number, number])[], x0 = 0, x1 = W): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(W * H * 4);
  for (const [top, bottom] of spans)
    for (let y = top; y <= bottom; y++) for (let x = x0; x < x1; x++) pixels[(y * W + x) * 4 + ALPHA] = 255;
  return pixels;
}

describe('deck fires', () => {
  it('stand part way up the side of the hull, not on a keel tip under it', () => {
    const plain = deckFiresOf(frame([[60, 79]]), W, H, ALPHA);
    const keeled = deckFiresOf(
      frame([
        [60, 79],
        [95, 97],
      ]),
      W,
      H,
      ALPHA,
    );
    expect(plain?.[1]).toBeGreaterThan(0.6);
    expect(plain?.[1]).toBeLessThan(0.79);
    expect(keeled?.[1]).toBe(plain?.[1]);
  });
});
