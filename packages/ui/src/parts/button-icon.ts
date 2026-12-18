import { escapeHtml } from './dom.js';

/** The sheet's grid: the pictures of a map's buttons in the order of the names a map stores
 *  (`BUTTON_ICONS` of `@open-northland/data`), row by row. `foundation.css` sizes it by the same grid. */
const SHEET_COLUMNS = 12;
const SHEET_ROWS = 12;
const FULL_PCT = 100;

/**
 * The picture of a map button's icon, by its place among the names a map stores: a box `className`
 * sizes, showing its cell of the sheet. A place the sheet lacks shows an empty box.
 */
export function buttonIconMarkup(index: number, className: string): string {
  const known = Number.isInteger(index) && index >= 0 && index < SHEET_COLUMNS * SHEET_ROWS;
  if (!known) return `<span class="${escapeHtml(className)}"></span>`;
  const x = ((index % SHEET_COLUMNS) / (SHEET_COLUMNS - 1)) * FULL_PCT;
  const y = (Math.floor(index / SHEET_COLUMNS) / (SHEET_ROWS - 1)) * FULL_PCT;
  return `<span class="${escapeHtml(className)} on-button-icon" style="background-position:${x}% ${y}%"></span>`;
}
