/** „Wysokości”'s ramp from the land's low end to its high end, its stops evenly apart: the last nine of
 *  the ten evenly spaced samples of matplotlib's "plasma" colour map (Nathaniel J. Smith and Stéfan van
 *  der Walt, released as CC0), violet through red to yellow. Its lightness only rises, so it reads under
 *  the common colour-vision deficiencies too, its hues are none of the ground's, and its darkest end
 *  keeps clear of the water's blue. Washed over the ground at `HEIGHT_WASH_ALPHA`, an editor design
 *  value. */
export const HEIGHT_RAMP: readonly number[] = [
  0x46039f, 0x7201a8, 0x9c179e, 0xbd3786, 0xd8576b, 0xed7953, 0xfb9f3a, 0xfdca26, 0xf0f921,
];
export const HEIGHT_WASH_ALPHA = 0.6;

const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const BYTE = 0xff;
const CHANNEL_SHIFTS = [RED_SHIFT, GREEN_SHIFT, 0] as const;

/** The ramp's colour at `t` in [0, 1] as `0xRRGGBB`, blended between its two nearest stops. */
export function heightRampColour(t: number): number {
  const at = Math.min(1, Math.max(0, t)) * (HEIGHT_RAMP.length - 1);
  const stop = Math.min(HEIGHT_RAMP.length - 2, Math.floor(at));
  const from = HEIGHT_RAMP[stop] ?? 0;
  const to = HEIGHT_RAMP[stop + 1] ?? from;
  const share = at - stop;
  let colour = 0;
  for (const shift of CHANNEL_SHIFTS) {
    const channel = Math.round(((from >> shift) & BYTE) * (1 - share) + ((to >> shift) & BYTE) * share);
    colour |= channel << shift;
  }
  return colour;
}
