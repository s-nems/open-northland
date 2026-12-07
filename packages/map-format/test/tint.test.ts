import { NEUTRAL_TINT, TINT_COLOUR_MAX } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { NEUTRAL_TINT_COLOUR, TintColour, tintColour, tintValue } from '../src/tint.js';

/** A dark tint whose red channel needs a leading zero. */
const DARK_BLUE = 0x0000c0;

describe('tint colours', () => {
  it('writes a colour as #rrggbb and reads it back', () => {
    expect(tintColour(DARK_BLUE)).toBe('#0000c0');
    expect(NEUTRAL_TINT_COLOUR).toBe('#808080');
    for (const colour of [0, DARK_BLUE, NEUTRAL_TINT, TINT_COLOUR_MAX]) {
      const written = tintColour(colour);
      expect(TintColour.safeParse(written).success).toBe(true);
      expect(tintValue(written)).toBe(colour);
    }
  });

  it('refuses a value that is no colour', () => {
    expect(() => tintColour(TINT_COLOUR_MAX + 1)).toThrow(RangeError);
    expect(() => tintColour(-1)).toThrow(RangeError);
  });
});
