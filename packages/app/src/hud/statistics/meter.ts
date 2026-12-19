import { element, setStyleVar, write } from '@open-northland/ui/parts/dom';
import { percentOf } from './percent.js';

/** A cell's meter: a bar filled to `share` (0..1, null hides it) and `text` beside it. */
export function writeMeter(cell: HTMLElement, share: number | null, text: string): void {
  let bar = cell.querySelector<HTMLElement>('.on-stats-meter');
  let figure = cell.querySelector<HTMLElement>('.on-stats-meter__figure');
  if (bar === null || figure === null) {
    bar = element('span', 'on-stats-meter');
    figure = element('span', 'on-stats-meter__figure');
    cell.replaceChildren(bar, figure);
  }
  bar.hidden = share === null;
  setStyleVar(bar, '--fill', `${percentOf(share ?? 0)}%`);
  write(figure, text);
}
