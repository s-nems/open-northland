import type { ArtCursorTheme, CursorSize, CursorState } from './model.js';

/** In CSS pixels, shared by an image's 1x and 2x exports. */
type Hotspot = readonly [x: number, y: number];

/** The tip of every pointed cursor but the hand's. */
const TIP: Hotspot = [2, 2];

/** Cursors held or aimed by their middle. */
const CENTRED: ReadonlySet<CursorState> = new Set(['grab', 'grabbing', 'crosshair', 'attack-move', 'text']);

/** The pointing hand's fingertip, which each picture has elsewhere. */
const FINGERTIP: Readonly<Record<ArtCursorTheme, Readonly<Record<CursorSize, Hotspot>>>> = {
  bone: { 24: [3, 2], 28: [3, 2], 32: [3, 2] },
  iron: { 24: [4, 2], 28: [4, 2], 32: [4, 2] },
  amber: { 24: [3, 2], 28: [3, 2], 32: [4, 2] },
  steel: { 24: [5, 2], 28: [5, 3], 32: [6, 3] },
};

export function cursorHotspot(theme: ArtCursorTheme, state: CursorState, size: CursorSize): Hotspot {
  if (state === 'pointer') return FINGERTIP[theme][size];
  return CENTRED.has(state) ? [size / 2, size / 2] : TIP;
}
