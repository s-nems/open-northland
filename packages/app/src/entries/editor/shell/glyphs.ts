/** The shell's own line glyphs, in the stroke style of the HUD's `GLYPH` set (`hud/dom/icons.ts`). */
export const SHELL_GLYPH = {
  help: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 18v.5"/></svg>',
  undo: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M9 6 4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3"/></svg>',
  redo: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="m15 6 5 5-5 5M20 11H10a5 5 0 0 0 0 10h3"/></svg>',
  play: '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
  library:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v5H4zM13 14h7v5h-7z"/></svg>',
  expand:
    '<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24"><path d="M5 10V5h5M19 14v5h-5M5 5l6 6M19 19l-6-6"/></svg>',
} as const;

/** Which part of the mouse a status-bar glyph lights. */
export type MousePart = 'left' | 'right' | 'middle' | 'wheel';

/** The body every mouse glyph shares: a rounded shell split into two buttons above the wheel. */
const MOUSE_BODY = '<rect x="5" y="2.5" width="14" height="19" rx="7"/><path d="M12 2.5v7M5 9.5h14"/>';
/** What each glyph fills or adds over the body. */
const MOUSE_PART: Readonly<Record<MousePart, string>> = {
  left: '<path class="editor-mouse-glyph__lit" d="M12 3A6.5 6.5 0 0 0 5.5 9.5H12Z"/>',
  right: '<path class="editor-mouse-glyph__lit" d="M12 3A6.5 6.5 0 0 1 18.5 9.5H12Z"/>',
  middle: '<rect class="editor-mouse-glyph__lit" x="10.5" y="4.5" width="3" height="5" rx="1.5"/>',
  wheel:
    '<rect class="editor-mouse-glyph__lit" x="10.5" y="4.5" width="3" height="5" rx="1.5"/><path d="M1 7l1.5-2L4 7M1 12l1.5 2L4 12"/>',
};

/** A mouse with the part the hint is about lit, for the status bar's mouse line. Decorative: the hint
 *  names the part in words for assistive technology. */
export function mouseGlyph(part: MousePart): string {
  return `<svg aria-hidden="true" class="on-glyph editor-mouse-glyph" viewBox="0 0 24 24">${MOUSE_BODY}${MOUSE_PART[part]}</svg>`;
}
