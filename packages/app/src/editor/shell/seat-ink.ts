import { type Language, PLAYER_COLOR_NAMES } from '@open-northland/data';
import type { ScriptDocument, TextsDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../i18n/index.js';
import { teamSwatch } from '../../view/accessibility/team-colour.js';
import { shownMapText } from './map-text.js';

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
export type SeatColor = (typeof PLAYER_COLOR_NAMES)[number];

/** A seat's chip in CSS colours: its lobby colour, and the ink its number reads in on it. */
export interface SeatChip {
  readonly fill: string;
  readonly ink: string;
}

const HEX_RADIX = 16;
const HEX_DIGITS = 6;
export const cssColour = (colour: number): string =>
  `#${colour.toString(HEX_RADIX).padStart(HEX_DIGITS, '0')}`;

/** The chip of a seat in `colour`, as the team colour setting shows it. */
export function seatChipOf(colour: SeatColor): SeatChip {
  const fill = teamSwatch(PLAYER_COLOR_NAMES.indexOf(colour));
  return { fill: cssColour(fill), ink: cssColour(seatInk(fill)) };
}

/** A lobby colour as running text names it, in lower case: „czerwony”. */
export function seatColourName(colour: SeatColor): string {
  const name = messages().animation.playerColors[PLAYER_COLOR_NAMES.indexOf(colour)] ?? colour;
  return name.toLocaleLowerCase(bcp47Tag());
}

/** What names a seat: its authored name, undefined without one, and its lobby colour. */
export interface SeatNaming {
  readonly name: string | undefined;
  readonly colour: SeatColor;
}

/** A scope's seats and texts, and the language its players' names are written in. */
export interface SeatNames {
  readonly script: Pick<ScriptDocument, 'seats'>;
  readonly texts: TextsDocument;
  readonly language: Language;
}

/** How seat `seat` is named: its authored name, shown safely, undefined without one, and its colour;
 *  undefined for a seat the roster lacks. */
export function seatNaming(names: SeatNames, seat: number): SeatNaming | undefined {
  const entry = names.script.seats.find((row) => row.seat === seat);
  if (entry === undefined) return undefined;
  const typed = entry.name === undefined ? '' : (names.texts.texts[entry.name]?.[names.language] ?? '');
  return { name: typed === '' ? undefined : shownMapText(typed), colour: entry.color };
}

/** How a seat's words bend: as the subject, as a preposition takes them („Desanty na gracza 4”), or at
 *  the start of a sentence. */
export type SeatCase = 'subject' | 'oblique' | 'start';
const SEAT_WORDS = { subject: 'seat', oblique: 'seatOblique', start: 'seatStart' } as const;

/** A seat in running text, as every part of the editor names it: „gracz 2 (Rhodes)” by its authored
 *  name, „gracz 8 (czarny)” by its lobby colour without one, so two seats of one colour stay apart, and
 *  „gracz 4 (nie ma na mapie)” for a seat the roster lacks (undefined); oblique „gracza 4 (…)”, at the
 *  start „Gracz 4 (…)”. */
export function seatText(
  words: EditorMessages['shell'],
  seat: number,
  naming: SeatNaming | undefined,
  grammar: SeatCase = 'subject',
): string {
  const name = naming === undefined ? words.missingSeat : (naming.name ?? seatColourName(naming.colour));
  return formatMessage(words[SEAT_WORDS[grammar]], { seat, name });
}
