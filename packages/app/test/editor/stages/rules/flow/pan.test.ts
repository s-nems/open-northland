// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LEFT_BUTTON,
  LEFT_HELD,
  MIDDLE_BUTTON,
  MIDDLE_HELD,
} from '../../../../../src/editor/controls/pointer-buttons.js';
import { pans, watchPan } from '../../../../../src/editor/stages/rules/flow/pan.js';

/** The view's size in px, where jsdom lays out nothing. */
const VIEW = 600;
/** Client px a press travels: under the threshold, and past it. */
const NUDGE = 2;
const DRAG = 40;
const START = { x: 100, y: 100 };

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEW);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Client px over design px of a frame drawn at twice its size. */
const FRAME_SCALE = 2;
/** Design px of the view's scrollbar. */
const SCROLLBAR = 20;

/** A board in its view with one card on it, watched for drags; the view scrolled to (`START`). */
function board() {
  const root = document.createElement('div');
  const scroll = document.createElement('div');
  const canvas = document.createElement('div');
  const card = document.createElement('button');
  card.className = 'editor-flow__card';
  canvas.append(card);
  scroll.append(canvas);
  root.append(scroll);
  document.body.append(root);
  scroll.scrollLeft = START.x;
  scroll.scrollTop = START.y;
  const began = vi.fn();
  watchPan({ scroll, holder: root, root, began });
  const clicks = vi.fn();
  root.addEventListener('click', clicks);
  return { root, scroll, canvas, card, began, clicks };
}

const pointer = (type: string, target: Element, x: number, button: number, buttons: number) =>
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: x,
      clientY: START.y,
      button,
      buttons,
    }),
  );

/** A press on `target` with `button` moved `by` client px left and let go, the page following it. */
function drag(target: Element, by: number, button: number, held: number): void {
  pointer('pointerdown', target, START.x, button, held);
  pointer('pointermove', document.body, START.x - by, button, held);
  pointer('pointerup', document.body, START.x - by, button, 0);
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, button }));
}

describe('dragging the flow board', () => {
  it('pans only past its threshold', () => {
    expect(pans(NUDGE, NUDGE)).toBe(false);
    expect(pans(DRAG, 0)).toBe(true);
  });

  it('drags the empty board with the left button, a nudge staying a click', () => {
    const { scroll, canvas, began, clicks } = board();
    drag(canvas, NUDGE, LEFT_BUTTON, LEFT_HELD);
    expect(scroll.scrollLeft).toBe(START.x);
    expect([began.mock.calls.length, clicks.mock.calls.length]).toEqual([0, 1]);
    drag(canvas, DRAG, LEFT_BUTTON, LEFT_HELD);
    expect(scroll.scrollLeft).toBe(START.x + DRAG);
    // The release of a drag is no click on the board.
    expect([began.mock.calls.length, clicks.mock.calls.length]).toEqual([1, 1]);
  });

  it('leaves a left press on a card to the card, and drags anywhere with the middle button', () => {
    const { scroll, card, began } = board();
    drag(card, DRAG, LEFT_BUTTON, LEFT_HELD);
    expect([scroll.scrollLeft, began.mock.calls.length]).toEqual([START.x, 0]);
    drag(card, DRAG, MIDDLE_BUTTON, MIDDLE_HELD);
    expect([scroll.scrollLeft, began.mock.calls.length]).toEqual([START.x + DRAG, 1]);
  });

  it('moves the board by design px in a scaled frame, and leaves a press on a scrollbar to it', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(VIEW);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEW - SCROLLBAR);
    const { scroll, canvas, began } = board();
    const onScreen = VIEW * FRAME_SCALE;
    scroll.getBoundingClientRect = () => new DOMRect(0, 0, onScreen, onScreen);
    drag(canvas, DRAG, LEFT_BUTTON, LEFT_HELD);
    expect(scroll.scrollLeft).toBe(START.x + DRAG / FRAME_SCALE);
    // A press on the scrollbar, past the view's client width on screen, drags nothing.
    const onScrollbar = (VIEW - SCROLLBAR / 2) * FRAME_SCALE;
    pointer('pointerdown', canvas, onScrollbar, LEFT_BUTTON, LEFT_HELD);
    pointer('pointermove', document.body, onScrollbar - DRAG, LEFT_BUTTON, LEFT_HELD);
    pointer('pointerup', document.body, onScrollbar - DRAG, LEFT_BUTTON, 0);
    expect([scroll.scrollLeft, began.mock.calls.length]).toEqual([START.x + DRAG / FRAME_SCALE, 1]);
  });

  it('ends a drag whose release the page never heard, and one Esc ends where it took the board', () => {
    const { root, scroll, canvas } = board();
    const panning = () => root.hasAttribute('data-panning');
    const cover = () => root.querySelector<HTMLElement>('.editor-flow__pan-cover');
    // The button came up outside the page: the next move holds none.
    pointer('pointerdown', canvas, START.x, LEFT_BUTTON, LEFT_HELD);
    pointer('pointermove', document.body, START.x - DRAG, LEFT_BUTTON, LEFT_HELD);
    expect([panning(), cover()?.hidden]).toEqual([true, false]);
    pointer('pointermove', document.body, START.x - 2 * DRAG, LEFT_BUTTON, 0);
    expect([panning(), cover()?.hidden, scroll.scrollLeft]).toEqual([false, true, START.x + DRAG]);

    // Esc ends the drag before the window hears it; the board stays where the drag took it.
    const windowKeys = vi.fn();
    root.addEventListener('keydown', windowKeys);
    pointer('pointerdown', canvas, START.x, LEFT_BUTTON, LEFT_HELD);
    pointer('pointermove', document.body, START.x - DRAG, LEFT_BUTTON, LEFT_HELD);
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    root.dispatchEvent(esc);
    expect([esc.defaultPrevented, windowKeys.mock.calls.length]).toEqual([true, 0]);
    expect([panning(), cover()?.hidden, scroll.scrollLeft]).toEqual([false, true, START.x + 2 * DRAG]);
    pointer('pointermove', document.body, START.x - 2 * DRAG, LEFT_BUTTON, LEFT_HELD);
    expect(scroll.scrollLeft).toBe(START.x + 2 * DRAG);
    // Esc with no drag under way is the window's.
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(windowKeys.mock.calls.length).toBe(1);
  });
});
