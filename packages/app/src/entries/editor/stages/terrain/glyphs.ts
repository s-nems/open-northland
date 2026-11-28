import { SHELL_GLYPH } from '../../shell/glyphs.js';
import type { ToolId } from './tools.js';

const glyph = (shapes: string): string =>
  `<svg aria-hidden="true" class="on-glyph" viewBox="0 0 24 24">${shapes}</svg>`;

/** The Terrain tools' line glyphs, in the stroke style of the HUD's `GLYPH` set (`hud/dom/icons.ts`). */
export const TOOL_GLYPH: Readonly<Record<ToolId, string>> = {
  pointer: SHELL_GLYPH.pointer,
  /* A brush laid over a patch of ground. */
  ground: glyph('<path d="M14.5 4.5 19.5 9.5 11 18H6v-5ZM12 7l5 5M3 21h18"/>'),
  /* A drop over two waves. */
  water: glyph(
    '<path d="M12 3s4.5 4.6 4.5 7.8a4.5 4.5 0 0 1-9 0C7.5 7.6 12 3 12 3ZM3 18c2-1.4 4-1.4 6 0s4 1.4 6 0 4-1.4 6 0M3 21.5c2-1.4 4-1.4 6 0s4 1.4 6 0 4-1.4 6 0"/>',
  ),
  /* A painter's palette with three dabs of colour. */
  tint: glyph(
    '<path d="M12 3a9 9 0 1 0 0 18c1.3 0 2-.9 2-2s-.7-1.6-.7-2.6S14.1 15 15.5 15H18a3 3 0 0 0 3-3c0-5-4-9-9-9Z"/><circle cx="7.5" cy="11" r="1.3"/><circle cx="10.5" cy="7" r="1.3"/><circle cx="15.5" cy="8.5" r="1.3"/>',
  ),
  /* A road running away, its middle line dashed. */
  road: glyph('<path d="M8.5 3 4 21M15.5 3 20 21M12 4v3M12 10.5v3M12 17v4"/>'),
  /* A dashed frame. */
  select: glyph('<rect x="4" y="5" width="16" height="14" stroke-dasharray="3 2.4"/>'),
  /* One cell of the map with a mark in it. */
  fix: glyph('<path d="M12 4 21 12 12 20 3 12Z"/><circle cx="12" cy="12" r="1.8"/>'),
  /* A hill and an arrow up. */
  raise: glyph('<path d="M2.5 20c4 0 5-7.5 9.5-7.5S17.5 20 21.5 20M12 9V3M9.2 5.8 12 3l2.8 2.8"/>'),
  /* A hollow and an arrow down. */
  lower: glyph('<path d="M2.5 11c4 0 5 8.5 9.5 8.500S17.5 11 21.5 11M12 3v6M9.2 6.2 12 9l2.8-2.8"/>'),
  /* Rough ground over the even ground it becomes. */
  smooth: glyph('<path d="M3 9l3-4 3 5 3-6 3 6 3-5 3 4M3 18c3-2 6-2 9 0s6 2 9 0"/>'),
  /* Even ground over the rough ground it becomes. */
  noise: glyph('<path d="M3 8c3-2 6-2 9 0s6 2 9 0M3 18l3-4 3 5 3-6 3 6 3-5 3 4"/>'),
  /* A level line with the ground brought up to it. */
  level: glyph('<path d="M3 8h18M5 20v-6l3.5-2h7L19 14v6M12 4v4M10 6l2 2 2-2"/>'),
  /* A cloud with rain falling from it. */
  weather: glyph(
    '<path d="M7 14.5a4 4 0 0 1 .4-8 5.5 5.5 0 0 1 10.4 1.6 3.3 3.3 0 0 1-.3 6.4ZM8.5 17.5 7.3 21M12.5 17.5 11.3 21M16.5 17.5 15.3 21"/>',
  ),
};
