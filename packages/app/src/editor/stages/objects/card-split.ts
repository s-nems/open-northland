import { element, setAttribute, setStyleVar, setTip } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { keyboardFocusWithin } from '../../controls/walk.js';

/** The card height the author last dragged to, in design px; kept in this browser only. */
const STORAGE_KEY = 'open-northland.editor.objectsCardHeight';
const HEIGHT_VAR = '--editor-objects-card-height';
const KEY_STEP_PX = 24;
const TALLER_KEY = 'ArrowUp';
const LOWER_KEY = 'ArrowDown';
const RESET_KEY = 'Enter';

function readHeight(): number | null {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY) ?? Number.NaN);
    return Number.isFinite(stored) && stored > 0 ? stored : null;
  } catch {
    // Storage denied (private mode): the card opens as high as its rows.
    return null;
  }
}

function storeHeight(height: number | null): void {
  try {
    if (height === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, String(Math.round(height)));
  } catch {
    // Storage denied: the height lasts as long as the editor stays open.
  }
}

/**
 * The edge between the catalogue and the card of what is armed: a drag gives the card a height of the
 * author's, the catalogue the rest, and a double click or Enter gives the card back the height of its
 * rows. The stylesheet keeps both within their least, so the edge only names a wish; the height kept is
 * the one the card then shows.
 */
export function createCardSplit(
  words: EditorMessages['objects']['cardSplit'],
  block: HTMLElement,
  card: HTMLElement,
): HTMLElement {
  const edge = element('div', 'editor-objects__split');
  edge.setAttribute('role', 'separator');
  edge.setAttribute('aria-orientation', 'horizontal');
  setAttribute(edge, 'aria-label', words.label);
  setTip(edge, words.tip);
  edge.tabIndex = 0;

  const apply = (height: number | null): void => {
    if (height === null) block.style.removeProperty(HEIGHT_VAR);
    else setStyleVar(block, HEIGHT_VAR, `${height}px`);
  };
  /** Ask for `height` and keep what the card shows of it, so the next drag starts where the edge stands. */
  const choose = (height: number): void => {
    apply(Math.max(0, height));
    const shown = card.offsetHeight;
    apply(shown);
    storeHeight(shown);
  };
  const reset = (): void => {
    apply(null);
    storeHeight(null);
  };
  apply(readHeight());

  /** Where a drag began: the pointer's client y and the card's height then; null between drags. */
  let drag: { readonly y: number; readonly height: number } | null = null;
  edge.addEventListener('pointerdown', (event) => {
    drag = { y: event.clientY, height: card.offsetHeight };
    edge.setPointerCapture(event.pointerId);
  });
  edge.addEventListener('lostpointercapture', () => {
    drag = null;
  });
  edge.addEventListener('pointermove', (event) => {
    if (drag === null) return;
    const box = block.getBoundingClientRect();
    // Client px over the block's design px.
    const scale = block.offsetHeight === 0 ? 1 : box.height / block.offsetHeight;
    choose(drag.height + (drag.y - event.clientY) / scale);
  });
  edge.addEventListener('dblclick', reset);
  // An edge the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(edge);
  edge.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const step = event.key === TALLER_KEY ? 1 : event.key === LOWER_KEY ? -1 : 0;
    if (step !== 0) choose(card.offsetHeight + step * KEY_STEP_PX);
    else if (event.key === RESET_KEY) reset();
    else return;
    event.preventDefault();
  });
  return edge;
}
