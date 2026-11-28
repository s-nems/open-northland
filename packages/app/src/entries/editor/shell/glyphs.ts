import type { ViewLayerId } from '../layers/catalogue.js';

/** The shell's own line glyphs, in the stroke style of the HUD's `GLYPH` set (`hud/dom/icons.ts`). */
export const SHELL_GLYPH = {
  help: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18v.5"/></svg>',
  undo: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M9 6 4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3"/></svg>',
  redo: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="m15 6 5 5-5 5M20 11H10a5 5 0 0 0 0 10h3"/></svg>',
  play: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
  expand:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M5 10V5h5M19 14v5h-5M5 5l6 6M19 19l-6-6"/></svg>',
  picture:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5"/><circle cx="15.5" cy="9" r="1.5"/></svg>',
  sound:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
} as const;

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

/** Which part of the mouse a status-bar glyph lights. */
export type MousePart = 'left' | 'right' | 'middle' | 'wheel';

/** The body every mouse glyph shares: a rounded shell split into two buttons above the wheel. */
const MOUSE_BODY = '<rect x="5" y="2.5" width="14" height="19" rx="7"/><path d="M12 2.5v7M5 9.5h14"/>';
/** The wheel, lit whole for the middle button and the wheel. */
const MOUSE_WHEEL = '<rect class="editor-mouse-glyph__lit" x="9.5" y="4" width="5" height="7.5" rx="2.5"/>';
/** What each glyph fills or adds over the body: the whole left or right half, or the whole wheel. */
const MOUSE_PART: Readonly<Record<MousePart, string>> = {
  left: '<path class="editor-mouse-glyph__lit" d="M12 2.5A7 7 0 0 0 5 9.5v5a7 7 0 0 0 7 7Z"/>',
  right: '<path class="editor-mouse-glyph__lit" d="M12 2.5A7 7 0 0 1 19 9.5v5a7 7 0 0 1-7 7Z"/>',
  middle: MOUSE_WHEEL,
  wheel: `${MOUSE_WHEEL}<path d="M1 7l1.5-2L4 7M1 12l1.5 2L4 12"/>`,
};

/** A mouse with the part the hint is about lit, for the status bar's mouse line. Decorative: the hint
 *  names the part in words for assistive technology. */
export function mouseGlyph(part: MousePart): string {
  return `<svg aria-hidden="true" class="on-glyph editor-mouse-glyph" viewBox="0 0 24 24">${MOUSE_BODY}${MOUSE_PART[part]}</svg>`;
}
