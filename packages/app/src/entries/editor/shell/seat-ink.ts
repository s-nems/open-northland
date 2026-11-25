const INK = 0x14110c;
const LIGHT_INK = 0xfff6de;
/** A colour this light or lighter takes the dark ink, a darker one the light ink: the relative
 *  luminance between the two inks' contrast with it. */
const LIGHT_COLOUR_LUMINANCE = 0.4;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const BYTE = 0xff;
const LUMA = { red: 0.2126, green: 0.7152, blue: 0.0722 } as const;

function luminance(colour: number): number {
  return (
    (LUMA.red * ((colour >> RED_SHIFT) & BYTE) +
      LUMA.green * ((colour >> GREEN_SHIFT) & BYTE) +
      LUMA.blue * (colour & BYTE)) /
    BYTE
  );
}

/** The ink a seat's number and outline take on the seat's `colour`: dark on a light colour, light on a
 *  dark one, so a black player's pennant still shows on a dark map. */
export function seatInk(colour: number): number {
  return luminance(colour) >= LIGHT_COLOUR_LUMINANCE ? INK : LIGHT_INK;
}
