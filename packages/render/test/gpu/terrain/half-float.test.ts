import { describe, expect, it } from 'vitest';
import { exactHalfBits, fromHalfBits } from '../../../src/gpu/terrain/half-float.js';

describe('exactHalfBits', () => {
  it('holds every page UV of a 256 px page exactly, and its pixel corners on a 4096 px one', () => {
    for (let pixel = 0; pixel <= 256; pixel++) {
      const uv = Math.fround(pixel / 256);
      const bits = exactHalfBits(uv);
      expect(bits === null ? null : fromHalfBits(bits)).toBe(uv);
    }
    expect(exactHalfBits(Math.fround(2047 / 4096))).not.toBeNull();
  });

  it('gives the bits IEEE half precision names', () => {
    expect(exactHalfBits(0)).toBe(0);
    expect(exactHalfBits(-0)).toBe(0x8000);
    expect(exactHalfBits(1)).toBe(0x3c00);
    expect(exactHalfBits(0.5)).toBe(0x3800);
    expect(exactHalfBits(-2)).toBe(0xc000);
    expect(exactHalfBits(65504)).toBe(0x7bff);
    // The smallest subnormal and the largest one.
    expect(exactHalfBits(2 ** -24)).toBe(0x0001);
    expect(exactHalfBits(1023 * 2 ** -24)).toBe(0x03ff);
  });

  it('refuses a value no half float holds', () => {
    expect(exactHalfBits(Math.fround(1 / 3))).toBeNull();
    expect(exactHalfBits(Math.fround(1 / 300))).toBeNull();
    expect(exactHalfBits(1 + 2 ** -11)).toBeNull();
    expect(exactHalfBits(65536)).toBeNull();
    expect(exactHalfBits(2 ** -25)).toBeNull();
    expect(exactHalfBits(Number.NaN)).toBeNull();
  });
});
