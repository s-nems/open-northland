import { PANEL_DEFAULT_PX } from './layout.js';

/** The width the viewer last dragged the editor's panel to, in design px; kept in this browser only. */
const STORAGE_KEY = 'open-northland.editor.panelWidth';

export function readPanelWidth(): number {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY) ?? Number.NaN);
    return Number.isFinite(stored) && stored > 0 ? stored : PANEL_DEFAULT_PX;
  } catch {
    // Storage denied (private mode): every editor opens at the default width.
    return PANEL_DEFAULT_PX;
  }
}

export function storePanelWidth(width: number): void {
  try {
    if (width === PANEL_DEFAULT_PX) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, String(Math.round(width)));
  } catch {
    // Storage denied: the width lasts as long as the editor stays open.
  }
}
