import type { RuleCategory } from '@open-northland/editor/rules';
import { lineGlyph } from '../../shell/glyphs.js';

/** One line glyph per group of the rule vocabulary, in the stroke style of the HUD's `GLYPH` set
 *  (`icons.ts` in `@open-northland/ui`): what a rule's row says the rule waits for and does. */
export const KIND_GLYPH: Readonly<Record<RuleCategory, string>> = {
  /* An hourglass: time and the run of the rules. */
  flow: lineGlyph('<path d="M6 3h12M6 21h12M7 3c0 5 5 5 5 9s-5 4-5 9M17 3c0 5-5 5-5 9s5 4 5 9"/>'),
  /* A crown: the game won, lost or carried on in the campaign. */
  ending: lineGlyph('<path d="M4 19h16M4 16 3 7l5 4 4-7 4 7 5-4-1 9Z"/>'),
  /* A pennant on its pole: a player. */
  players: lineGlyph('<path d="M6 21V3M6 4h13l-3 4 3 4H6"/>'),
  /* A head and shoulders. */
  people: lineGlyph('<circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>'),
  /* A map pin. */
  places: lineGlyph(
    '<path d="M12 21.5S5.5 15 5.5 9.5a6.5 6.5 0 0 1 13 0C18.5 15 12 21.5 12 21.5Z"/><circle cx="12" cy="9.5" r="2"/>',
  ),
  /* A ship under one sail. */
  vehicles: lineGlyph('<path d="M2.5 15h19l-3 5.5h-13ZM11.5 15V3l7 9h-7"/>'),
  /* A house with its door. */
  buildings: lineGlyph('<path d="M3 11.5 12 4l9 7.5M5.5 10v10.5h13V10M10 20.5v-6h4v6"/>'),
  /* A crate seen from its corner. */
  goods: lineGlyph('<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5ZM3.5 7.5 12 12l8.5-4.5M12 12v9"/>'),
  /* Two peaks. */
  map: lineGlyph('<path d="M2 19.5 9 6l4 7.5 2.5-4 6.5 10Z"/>'),
  /* A speech bubble. */
  messages: lineGlyph('<path d="M3.5 4.5h17v11.5H11l-5 4.5V16H3.5Z"/>'),
};

/** The glyph of each kind of thing a tab of things adds, in the same stroke style. */
export const THING_GLYPH = {
  point: KIND_GLYPH.places,
  /* A circle round its centre. */
  area: lineGlyph('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="1.5"/>'),
  /* A square round its centre. */
  square: lineGlyph('<rect x="4" y="4" width="16" height="16"/><circle cx="12" cy="12" r="1.5"/>'),
  /* A line through three points. */
  route: lineGlyph(
    '<path d="M5 18 11 8l7 6"/><circle cx="5" cy="18" r="1.8"/><circle cx="11" cy="8" r="1.8"/><circle cx="18" cy="14" r="1.8"/>',
  ),
  people: KIND_GLYPH.people,
  buildings: KIND_GLYPH.buildings,
  vehicles: KIND_GLYPH.vehicles,
  /* A paw. */
  animals: lineGlyph(
    '<circle cx="6" cy="10.5" r="1.8"/><circle cx="9.8" cy="6.5" r="1.8"/><circle cx="14.2" cy="6.5" r="1.8"/><circle cx="18" cy="10.5" r="1.8"/><path d="M12 12.5c-2.8 0-5 3.4-5 5.6 0 1.6 1.4 2.3 2.9 1.9l2.1-.6 2.1.6c1.5.4 2.9-.3 2.9-1.9 0-2.2-2.2-5.6-5-5.6Z"/>',
  ),
  /* A crate of goods. */
  tribute: KIND_GLYPH.goods,
  /* A mast sending its waves. */
  signal: lineGlyph(
    '<path d="M12 11v10M9 21h6M8.5 7.5a5 5 0 0 0 0 7M15.5 7.5a5 5 0 0 1 0 7M5.5 4.5a9 9 0 0 0 0 13M18.5 4.5a9 9 0 0 1 0 13"/><circle cx="12" cy="11" r="1.5"/>',
  ),
  /* A tally of four strokes crossed by a fifth. */
  counter: lineGlyph('<path d="M6 5v14M10 5v14M14 5v14M18 5v14M3.5 16.5l17-9"/>'),
  /* A button under the pointer that presses it. */
  button: lineGlyph(
    '<rect x="2.5" y="4.5" width="15" height="9" rx="2.5"/><path d="M13 11v10l2.6-2.4 1.6 3.4 2-.9-1.6-3.4H21Z"/>',
  ),
  /* A way forking in two, an arrow at each end. */
  question: lineGlyph(
    '<path d="M12 21.5V13M12 13 5 4.5M12 13l7-8.5M5 4.5h4.5M5 4.5V9M19 4.5h-4.5M19 4.5V9"/>',
  ),
} as const;
