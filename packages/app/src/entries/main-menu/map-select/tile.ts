import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { node } from '../dom.js';
import {
  difficultyMark,
  listLine,
  narratorBadge,
  paintMapThumb,
  refusedReason,
  shownTitle,
  tagElements,
  versionElement,
} from './card.js';
import { gameLogoBadge } from './game-logo.js';

/** A listed map as a button. A free map is a card of its picture and what tells it apart; a lesson and a
 *  test scene, which come in an order and explain themselves, are a line with their description. */
export function mapTile(item: MapSelectItem, onSelect: () => void): HTMLButtonElement {
  const lesson = item.tutorialStep;
  const line = lesson !== undefined || item.kind === 'scene';
  const button = node('button', 'main-menu__map-row');
  button.type = 'button';
  button.addEventListener('click', onSelect);
  button.classList.toggle('is-line', line);
  if (lesson !== undefined) button.append(node('span', 'main-menu__lesson-number', String(lesson)));
  if (item.kind === 'map') {
    const thumb = node('div', 'main-menu__map-thumb');
    paintMapThumb(thumb, item);
    if (item.game !== undefined) thumb.append(gameLogoBadge(item.game));
    button.append(thumb);
  }

  const text = node('div', 'main-menu__map-row-text');
  const name = node('div', 'main-menu__map-row-name');
  name.append(node('span', 'main-menu__map-row-title', shownTitle(item)));
  const version = versionElement(item);
  if (version !== null) name.append(version);
  const narrator = narratorBadge(item);
  if (narrator !== null) name.append(narrator);
  if (lesson === 1)
    name.append(node('span', 'main-menu__tutorial-start', messages().mainMenu.mapSelect.tutorialRecommended));
  name.append(...tagElements(item));
  const meta = node('div', 'main-menu__map-row-meta');
  meta.append(node('span', '', line ? (item.description?.text ?? '') : listLine(item)));
  const difficulty = line ? null : difficultyMark(item);
  if (difficulty !== null) meta.append(difficulty);
  text.append(name, meta);

  const reason = refusedReason(item);
  if (reason !== null) {
    button.classList.add('is-refused');
    // The warning sign says the game will not load it; a narrow card cuts the line, so the whole
    // reason is the card's tooltip, and the details say it too.
    button.title = reason;
    const warning = node('div', 'main-menu__map-row-reason');
    warning.innerHTML = GLYPH.warning;
    warning.append(node('span', '', reason));
    text.append(warning);
  }
  button.append(text);
  return button;
}
