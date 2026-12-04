import { element } from '../../../../hud/dom/parts/dom.js';
import { LEFT_BUTTON, LEFT_HELD, MIDDLE_BUTTON, MIDDLE_HELD } from '../../../controls/pointer-buttons.js';
import { escapeCancels } from './escape.js';

/** Client px a press travels before it drags the board, an editor design value that keeps a click on
 *  the empty board a click. */
const PAN_THRESHOLD_PX = 4;

/** Whether a press moved (`dx`, `dy`) client px from where it began drags the board. */
export const pans = (dx: number, dy: number): boolean => Math.hypot(dx, dy) >= PAN_THRESHOLD_PX;

/** What takes the left button's press on the board itself: a card, a plan, a card's tools, an arrow's
 *  hit stroke and grip, the link menu and the overview's spot. Anywhere else the left button drags the
 *  board. */
const PRESSABLE = [
  '.editor-flow__card',
  '.editor-flow__plan',
  '.editor-flow__card-tools',
  '.editor-flow__hit',
  '.editor-flow__grip',
  '.editor-flow__unlink',
  '.editor-flow__link-menu',
  '.editor-flow__spot',
].join(', ');

export interface PanDeps {
  /** The scrolled view the board stands in. */
  readonly scroll: HTMLElement;
  /** What holds the view, where a drag lays its cover over it. */
  readonly holder: HTMLElement;
  /** The flow's root, marked `data-panning` while a drag moves the board. */
  readonly root: HTMLElement;
  /** A drag of the board began. */
  readonly began: () => void;
}

export interface Pan {
  /** Whether a drag moves the board now. */
  panning(): boolean;
  cancel(): void;
}

/** Dragging the board with the mouse: the left button from its empty room, the middle button from
 *  anywhere on it, cards and arrows included. A press that never travels `pans` stays a click; Esc
 *  ends a drag where it took the board. The page follows the press, not a pointer capture, whose start
 *  restyles the whole board; a cover over the view holds the cursor and keeps the pointer off the cards
 *  it passes. */
export function watchPan(deps: PanDeps): Pan {
  const { scroll, root } = deps;
  const cover = element('div', 'editor-flow__pan-cover');
  cover.hidden = true;
  deps.holder.append(cover);
  let press: {
    readonly pointer: number;
    readonly held: number;
    readonly x: number;
    readonly y: number;
    readonly left: number;
    readonly top: number;
    /** Client px over the view's design px. */
    readonly scale: number;
    panning: boolean;
  } | null = null;
  /** A drag just ended, so the click its release makes is not a click on the board. */
  let dragged = false;
  let stopEscape: (() => void) | null = null;

  /** Whether the press of `event` lands on the view's scrollbars, which scroll it themselves. */
  const onScrollbar = (event: PointerEvent, scale: number): boolean => {
    const rect = scroll.getBoundingClientRect();
    return (
      (event.clientX - rect.left) / scale >= scroll.clientWidth ||
      (event.clientY - rect.top) / scale >= scroll.clientHeight
    );
  };
  const moved = (event: PointerEvent): void => {
    if (press === null || event.pointerId !== press.pointer) return;
    // A release this page never heard: the press is over.
    if ((event.buttons & press.held) === 0) {
      end();
      return;
    }
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.panning) {
      if (!pans(dx, dy)) return;
      press.panning = true;
      root.dataset.panning = '';
      cover.hidden = false;
      stopEscape = escapeCancels(end);
      deps.began();
    }
    scroll.scrollLeft = press.left - dx / press.scale;
    scroll.scrollTop = press.top - dy / press.scale;
  };
  const released = (event: PointerEvent): void => {
    if (press === null || event.pointerId !== press.pointer) return;
    dragged = press.panning;
    end();
    // Where the release makes no click, the next click is the board's own again.
    if (dragged)
      setTimeout(() => {
        dragged = false;
      });
  };
  function end(): void {
    if (press?.panning === true) delete root.dataset.panning;
    stopEscape?.();
    stopEscape = null;
    cover.hidden = true;
    press = null;
    window.removeEventListener('pointermove', moved);
    window.removeEventListener('pointerup', released);
    window.removeEventListener('pointercancel', end);
  }

  // Heard before the controls on the board, which keep their presses to themselves.
  scroll.addEventListener(
    'pointerdown',
    (event) => {
      dragged = false;
      if (press !== null || event.pointerType === 'touch' || !(event.target instanceof Element)) return;
      const middle = event.button === MIDDLE_BUTTON;
      if (!middle && (event.button !== LEFT_BUTTON || event.target.closest(PRESSABLE) !== null)) return;
      const rect = scroll.getBoundingClientRect();
      const scale = rect.width / scroll.offsetWidth || 1;
      if (onScrollbar(event, scale)) return;
      press = {
        pointer: event.pointerId,
        held: middle ? MIDDLE_HELD : LEFT_HELD,
        x: event.clientX,
        y: event.clientY,
        left: scroll.scrollLeft,
        top: scroll.scrollTop,
        scale,
        panning: false,
      };
      window.addEventListener('pointermove', moved);
      window.addEventListener('pointerup', released);
      window.addEventListener('pointercancel', end);
    },
    { capture: true },
  );
  // The browser's own scrolling by the middle button starts on its mouse press.
  scroll.addEventListener(
    'mousedown',
    (event) => {
      if (event.button === MIDDLE_BUTTON) event.preventDefault();
    },
    { capture: true },
  );
  // The click a drag's release makes is not a click on the board.
  root.addEventListener(
    'click',
    (event) => {
      if (!dragged) return;
      dragged = false;
      event.stopPropagation();
    },
    { capture: true },
  );
  return { panning: () => press?.panning === true, cancel: end };
}
