const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const BYTE = 0xff;

/** The red, green and blue bytes of an `0xRRGGBB` colour. */
export function rgbChannels(colour: number): readonly [number, number, number] {
  return [(colour >> RED_SHIFT) & BYTE, (colour >> GREEN_SHIFT) & BYTE, colour & BYTE];
}

/** The `0xRRGGBB` colour of three channel bytes. */
export function rgbColour(red: number, green: number, blue: number): number {
  return (red << RED_SHIFT) | (green << GREEN_SHIFT) | blue;
}
