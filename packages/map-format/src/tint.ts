import { NEUTRAL_TINT, TINT_COLOUR_MAX } from '@open-northland/data';
import { z } from 'zod';

const HEX_RADIX = 16;
const HEX_DIGITS = 6;

/** A tint a rule line writes: the `0xRRGGBB` colour as `#rrggbb`, lowercase, which the ground is
 *  multiplied by, channel / 128. {@link NEUTRAL_TINT_COLOUR} takes the tint off. */
export const TintColour = z.string().regex(/^#[0-9a-f]{6}$/, 'a colour as #rrggbb, lowercase');
export type TintColour = z.infer<typeof TintColour>;

/** The tint that changes nothing, as a rule line writes it. */
export const NEUTRAL_TINT_COLOUR: TintColour = tintColour(NEUTRAL_TINT);

/** `colour`, a `0xRRGGBB` value, as a rule line writes it. */
export function tintColour(colour: number): TintColour {
  if (!Number.isInteger(colour) || colour < 0 || colour > TINT_COLOUR_MAX)
    throw new RangeError(`tint: ${colour} is no 0xRRGGBB colour`);
  return `#${colour.toString(HEX_RADIX).padStart(HEX_DIGITS, '0')}`;
}

/** The `0xRRGGBB` value of a rule line's tint. */
export function tintValue(colour: TintColour): number {
  return Number.parseInt(colour.slice(1), HEX_RADIX);
}
