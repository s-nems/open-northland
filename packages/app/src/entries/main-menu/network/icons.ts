import { GLYPH } from '@open-northland/ui/icons';

const glyph = (paths: string): string =>
  `<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24">${paths}</svg>`;

/** The line drawings of the multiplayer screen, in the strokes of the game's own. */
export const ICON = {
  lock: GLYPH.lock,
  plus: GLYPH.plus,
  check: GLYPH.check,
  eye: GLYPH.eye,
  swords: GLYPH.swords,
  person: glyph('<circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-4 3-6.5 7-6.5s7 2.5 7 6.5"/>'),
  group: glyph(
    '<circle cx="8.5" cy="8.5" r="3"/><circle cx="16.5" cy="9.5" r="2.4"/><path d="M3 19c0-3.4 2.4-5.4 5.5-5.400S14 15.6 14 19M15.5 14.200c3 0 5 1.7 5 4.8"/>',
  ),
  send: glyph('<path d="M4 12h15M13 6l6 6-6 6"/>'),
  more: glyph('<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.4"/>'),
  down: glyph('<path d="M7 10l5 5 5-5"/>'),
} as const;

/** `element` led by `icon`. */
export function withIcon<E extends HTMLElement>(element: E, icon: keyof typeof ICON): E {
  element.insertAdjacentHTML('afterbegin', ICON[icon]);
  return element;
}
