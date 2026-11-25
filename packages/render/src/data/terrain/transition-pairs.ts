/** The mask of a triangle's three corners, bit `i` its corner `i` in the order of the pair's coords
 *  (A: own, south-east, south-west; B: own, east, south-east). */
export const ALL_CORNERS = 0b111;

/**
 * Which of a transition's six pairs is opaque at exactly the corners of a mask, indexed by the mask
 * (0 and {@link ALL_CORNERS} never index). Measured from the `overlay_road_a` alpha of both road
 * transitions: the pair's opaque corners are the mask's bits.
 */
export const PAIR_BY_CORNERS: Readonly<Record<'a' | 'b', readonly number[]>> = {
  a: [-1, 5, 3, 1, 4, 0, 2],
  b: [-1, 5, 4, 0, 3, 1, 2],
};

// A 32-bit integer mix (the lowbias32 finalizer).
const MIX_SHIFT_A = 16;
const MIX_MUL_A = 0x7feb352d;
const MIX_SHIFT_B = 15;
const MIX_MUL_B = 0x846ca68b;

/** The bits of `value` mixed, so that neighbouring values pick uncorrelated variants of a transition. */
export function mixBits(value: number): number {
  let h = value >>> 0;
  h ^= h >>> MIX_SHIFT_A;
  h = Math.imul(h, MIX_MUL_A);
  h ^= h >>> MIX_SHIFT_B;
  h = Math.imul(h, MIX_MUL_B);
  h ^= h >>> MIX_SHIFT_A;
  return h;
}
