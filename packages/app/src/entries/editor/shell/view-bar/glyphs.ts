import type { ViewLayerId } from '../../layers/catalogue.js';

const glyph = (shapes: string): string =>
  `<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24">${shapes}</svg>`;

/** The view layers' glyphs on the top bar, in the same stroke style. */
export const LAYER_GLYPH: Readonly<Record<ViewLayerId, string>> = {
  /* Contour lines round a peak. */
  heights: glyph('<path d="M2.5 20.5 9.5 6l4 7 2.5-3.5 5.5 11ZM6.3 13h5.2M4.4 17h12.8"/>'),
  /* Two footprints, a sole and a heel each. */
  walk: glyph(
    '<ellipse cx="8" cy="8" rx="3.2" ry="4.6"/><ellipse cx="16" cy="12.5" rx="3.2" ry="4.6"/><path d="M6.4 15.6h3.2M14.4 20.1h3.2"/>',
  ),
  /* A hex split into four. */
  grid: glyph('<path d="M12 2.5 21.5 12 12 21.5 2.5 12ZM7.25 7.25l9.5 9.5M16.75 7.25l-9.5 9.5"/>'),
  /* Patches of ground in flat colours, one filled. */
  flat: glyph(
    '<path d="M4 4h16v16H4ZM4 12.5c3-1.5 5 1.5 8 0s5-3 8-2M11 4c-1 3 1 5 0 8.5"/><path fill="currentColor" fill-opacity=".45" stroke="none" d="M4 12.5c3-1.5 5 1.5 8 0V20H4Z"/>',
  ),
  /* A dashed ring round a start. */
  starts: glyph(
    '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3.2 2.6"/><circle cx="12" cy="12" r="2.5"/>',
  ),
  /* A pennant on its pole. */
  owners: glyph('<path d="M6 3v18M6 4h12l-3 4.5 3 4.5H6M4 21h4"/>'),
  /* A hex taken by a thing standing in it. */
  occupied: glyph('<path d="M12 2.5 21.5 12 12 21.5 2.5 12ZM9.5 9.5h5v5h-5Z"/>'),
  /* Ingots stacked as a deposit's amount. */
  amounts: glyph('<path d="M2.5 20 4 15.5h7l1.5 4.5ZM11.5 20l1.5-4.5h7l1.5 4.5ZM7 15l1.5-4.5h7L17 15Z"/>'),
  /* Three overlapping dabs of colour. */
  tints: glyph(
    '<circle cx="9" cy="9.5" r="5"/><circle cx="15" cy="9.5" r="5"/><circle cx="12" cy="15" r="5"/>',
  ),
};

/** Stacked layers: the list of every view layer. */
export const LAYERS_GLYPH = glyph('<path d="M12 3.5 21 8.5 12 13.5 3 8.5ZM3 12.5l9 5 9-5M3 16.5l9 5 9-5"/>');
