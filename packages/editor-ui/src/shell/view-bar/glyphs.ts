import type { ViewLayerId } from '../../layers/catalogue.js';
import { lineGlyph } from '../glyphs.js';

/** The view layers' glyphs on the status bar, in the shell glyphs' stroke style. */
export const LAYER_GLYPH: Readonly<Record<ViewLayerId, string>> = {
  /* Contour lines round a peak. */
  heights: lineGlyph('<path d="M2.5 20.5 9.5 6l4 7 2.5-3.5 5.5 11ZM6.3 13h5.2M4.4 17h12.8"/>'),
  /* Two footprints, a sole and a heel each. */
  walk: lineGlyph(
    '<ellipse cx="8" cy="8" rx="3.2" ry="4.6"/><ellipse cx="16" cy="12.5" rx="3.2" ry="4.6"/><path d="M6.4 15.6h3.2M14.4 20.1h3.2"/>',
  ),
  /* A hex split into four. */
  grid: lineGlyph('<path d="M12 2.5 21.5 12 12 21.5 2.5 12ZM7.25 7.25l9.5 9.5M16.75 7.25l-9.5 9.5"/>'),
  /* Patches of ground in flat colours, one filled. */
  flat: lineGlyph(
    '<path d="M4 4h16v16H4ZM4 12.5c3-1.5 5 1.5 8 0s5-3 8-2M11 4c-1 3 1 5 0 8.5"/><path fill="currentColor" fill-opacity=".45" stroke="none" d="M4 12.5c3-1.5 5 1.5 8 0V20H4Z"/>',
  ),
  /* A tree drawn in dashes, the ground showing through its crown. */
  seeThrough: lineGlyph(
    '<circle cx="12" cy="9" r="6" stroke-dasharray="2.6 2.2"/><path d="M12 15v6.5M8 21.5h8"/>',
  ),
  /* A dashed ring round a start. */
  starts: lineGlyph(
    '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3.2 2.6"/><circle cx="12" cy="12" r="2.5"/>',
  ),
  /* A pennant on its pole. */
  owners: lineGlyph('<path d="M6 3v18M6 4h12l-3 4.5 3 4.5H6M4 21h4"/>'),
  /* A signpost with a board each way, the game's own overlay button. */
  signposts: lineGlyph('<path d="M9 21.5V2.5M9 3.5h10.8l-2.4 3.6 2.4 3.6H9M9 12H4.2l2.4 3.6-2.4 3.6H9"/>'),
  /* A tree standing in the hex it takes. */
  occupied: lineGlyph('<path d="M3 17 12 12.5 21 17 12 21.5ZM12 17V9.5"/><circle cx="12" cy="6.5" r="3.5"/>'),
  /* Ingots stacked as a deposit's amount. */
  amounts: lineGlyph(
    '<path d="M2.5 20 4 15.5h7l1.5 4.5ZM11.5 20l1.5-4.5h7l1.5 4.5ZM7 15l1.5-4.5h7L17 15Z"/>',
  ),
  /* Three overlapping dabs of colour. */
  tints: lineGlyph(
    '<circle cx="9" cy="9.5" r="5"/><circle cx="15" cy="9.5" r="5"/><circle cx="12" cy="15" r="5"/>',
  ),
  /* A tag on a string: a thing's label. */
  labels: lineGlyph(
    '<path d="M3.5 4h9l8 8-8.5 8.5-8.5-8.5Z"/><circle cx="8" cy="8.5" r="1.6"/><path d="M11 13.5h5M9.5 16.5h3"/>',
  ),
};

/** „Ruchy ze skryptu”: an arrow through two points. */
export const MOVES_GLYPH = lineGlyph(
  '<circle cx="4.5" cy="18.5" r="2"/><circle cx="11" cy="9" r="2"/><path d="M5.6 16.8 9.9 10.7M12.9 9.6 20.5 12M17 9.2l3.5 2.8-2.2 3.9"/>',
);

/** „Plany komputera”: an arrow into a dashed hex, a task's target. */
export const PLANS_GLYPH = lineGlyph(
  '<path stroke-dasharray="2.4 1.8" d="M15 3.5 20.5 6.75v6.5L15 16.5 9.5 13.25v-6.5Z"/><path d="M2.5 21.5 10 14M6 14h4v4"/>',
);
