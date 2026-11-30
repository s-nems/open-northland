import type { EditorMinimapSize } from '../../../view/settings/store.js';

/** The shell's own line glyphs, in the stroke style of the HUD's `GLYPH` set (`hud/dom/icons.ts`). */
export const SHELL_GLYPH = {
  help: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18v.5"/></svg>',
  undo: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M9 6 4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3"/></svg>',
  redo: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="m15 6 5 5-5 5M20 11H10a5 5 0 0 0 0 10h3"/></svg>',
  play: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
  picture:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5"/><circle cx="15.5" cy="9" r="1.5"/></svg>',
  sound:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4zM16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  /* A folder with a plus on its face, for a new folder. */
  newFolder:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3ZM12 11v6M9 14h6"/></svg>',
  /* The plain pointer: an arrow cursor. */
  pointer:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M6 3v16l4.4-4.2 3 6.7 2.7-1.2-3-6.6H19Z"/></svg>',
  /* An arrow out to the window's edge, and one back from it: the panel stretched over the map and back. */
  stretch:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M20 4v16M4 12h12M12 8l4 4-4 4"/></svg>',
  restore:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M20 4v16M16 12H4M8 8l-4 4 4 4"/></svg>',
  /* A ringed „i”: a fact the author reads and cannot change. */
  info: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v6M12 7.5v.01"/></svg>',
  /* Six dots in two columns: the grip a row of a page is dragged by. */
  grip: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01"/></svg>',
  /* Four lines of a paragraph set to the left, in the middle, to the right and to both edges. */
  alignLeft:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 6h16M4 10h10M4 14h16M4 18h10"/></svg>',
  alignCenter:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 6h16M7 10h10M4 14h16M7 18h10"/></svg>',
  alignRight:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 6h16M10 10h10M4 14h16M10 18h10"/></svg>',
  alignJustify:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 6h16M4 10h16M4 14h16M4 18h16"/></svg>',
  /* A sheet over the one it was copied from: a duplicate. */
  duplicate:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M9 8h11v12H9zM5 16V4h11"/></svg>',
  /* A cog with eight teeth round its hub. */
  gear: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M10.3 3h3.4l.5 2.4 1.7.9 2.2-1.1 2.4 2.4-1.1 2.2.9 1.7 2.4.5v3.4l-2.4.5-.9 1.7 1.1 2.2-2.4 2.4-2.2-1.1-1.7.9-.5 2.4h-3.4l-.5-2.4-1.7-.9-2.2 1.1-2.4-2.4 1.1-2.2-.9-1.7L3 13.7v-3.4l2.4-.5.9-1.7-1.1-2.2 2.4-2.4 2.2 1.1 1.7-.9Z"/><circle cx="12" cy="12" r="3"/></svg>',
} as const;

/** „↑” „↓”: moving a line, a rule or a page's block one place earlier or later. */
export const MOVE_ARROWS = { up: '↑', down: '↓' } as const;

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

/** The view's frame with the minimap in its bottom right corner, at each size of the minimap: the
 *  corner panel's side in the glyph's 24-unit box. */
const MINIMAP_GLYPH_SIDE: Readonly<Record<EditorMinimapSize, number>> = { s: 7, m: 10.5, l: 14 };
const GLYPH_FRAME_END = 21;

/** The minimap size button's glyph at `size`, a picture of the size it shows. */
export function minimapSizeGlyph(size: EditorMinimapSize): string {
  const at = GLYPH_FRAME_END - MINIMAP_GLYPH_SIDE[size];
  return `<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M3 4h18v17H3Z"/><path fill="currentColor" fill-opacity=".45" d="M${at} ${at}H${GLYPH_FRAME_END}V${GLYPH_FRAME_END}H${at}Z"/></svg>`;
}
