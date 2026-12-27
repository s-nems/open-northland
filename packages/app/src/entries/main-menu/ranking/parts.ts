import type { RankedStanding } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { formatPoints, formatRecord } from './format.js';

/** What the pages of the ranking are laid out from, in the classes of the multiplayer screen. */

/** Two columns: what the page is about, as tall as the window, and the cards beside it. */
export function pageColumns() {
  const element = node('div', 'network-menu__columns ranking-page');
  const main = node('div', 'network-menu__main');
  const side = node('div', 'network-menu__side');
  element.append(main, side);
  return {
    element,
    side,
    show(about: readonly Node[], cards: readonly Node[]): void {
      side.hidden = false;
      main.replaceChildren(...about);
      side.replaceChildren(...cards);
    },
    /** One word in place of the page. */
    say(notice: HTMLElement): void {
      const panel = node('section', 'network-hall__card ranking-list');
      panel.append(notice);
      side.hidden = true;
      main.replaceChildren(panel);
    },
  };
}

/** A panel under its title; `aside` stands at the title's end. */
export function card(title: string, className: string, ...aside: readonly Node[]): HTMLElement {
  const element = node('section', `network-hall__card ${className}`);
  const head = node('header', 'network-own__head');
  head.append(node('h2', '', title), ...aside);
  element.append(head);
  return element;
}

/** A player's place, points and record in a season, each over what it is. */
export function standingFigures({ place, rating, won, lost }: RankedStanding): HTMLElement {
  const { columns } = messages().ranking;
  const list = node('dl', 'ranking-figures');
  for (const [label, value] of [
    [columns.place, String(place)],
    [columns.points, formatPoints(rating)],
    [columns.record, formatRecord(won, lost)],
  ] as const) {
    const box = node('div');
    box.append(node('dt', '', label), node('dd', '', value));
    list.append(box);
  }
  return list;
}
