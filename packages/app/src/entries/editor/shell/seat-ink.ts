import { MAP_PLAYER_COLORS } from '@open-northland/data';
import { bcp47Tag, messages } from '../../../i18n/index.js';
import { teamSwatch } from '../../../view/accessibility/team-colour.js';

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

/** A seat's lobby colour. */
export type SeatColour = (typeof MAP_PLAYER_COLORS)[number];

/** A seat's chip in CSS colours: its lobby colour, and the ink its number reads in on it. */
export interface SeatChip {
  readonly fill: string;
  readonly ink: string;
}

const HEX_RADIX = 16;
const HEX_DIGITS = 6;
const cssColour = (colour: number): string => `#${colour.toString(HEX_RADIX).padStart(HEX_DIGITS, '0')}`;

/** The chip of a seat in `colour`, as the team colour setting shows it. */
export function seatChipOf(colour: SeatColour): SeatChip {
  const fill = teamSwatch(MAP_PLAYER_COLORS.indexOf(colour));
  return { fill: cssColour(fill), ink: cssColour(seatInk(fill)) };
}

/** A lobby colour as running text names it, in lower case: „czerwony”. */
export function seatColourName(colour: SeatColour): string {
  const name = messages().animation.playerColors[MAP_PLAYER_COLORS.indexOf(colour)] ?? colour;
  return name.toLocaleLowerCase(bcp47Tag());
}
