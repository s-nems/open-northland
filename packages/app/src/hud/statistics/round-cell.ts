import { element, setTip } from '@open-northland/ui/parts/dom';

/** Design px of a table column that holds a round button. */
export const BUTTON_TRACK = '24px';

/** The class of a row's round button, which a row turns while its group is open. */
export const ROUND_CELL_CLASS = 'on-stats-go';

/** The round button a row leads to its thing with, or opens its group with; the row's press does the
 *  same. */
export function roundButtonCell(cell: HTMLElement, glyph: string, tip: string, hidden = false): void {
  if (cell.firstChild === null) {
    const round = element('span', `on-round ${ROUND_CELL_CLASS}`, glyph);
    round.setAttribute('aria-hidden', 'true');
    cell.append(round);
  }
  cell.firstElementChild?.toggleAttribute('hidden', hidden);
  setTip(cell, hidden ? '' : tip);
}
