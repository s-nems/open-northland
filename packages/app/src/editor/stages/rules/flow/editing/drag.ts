import type { ViewPoint } from '../view.js';

/** Design px from the scrolled view's edge where a drag scrolls it, and the design px it scrolls per
 *  frame there: editor design values. */
const EDGE_PX = 36;
const STEP_PX = 14;

/** Client px over the design px of `node`, a part of the scaled editor plane. */
const scaleOf = (node: HTMLElement): number => node.getBoundingClientRect().width / node.offsetWidth || 1;

/** The point of `canvas`, the flow's grid, under the pointer at (`clientX`, `clientY`), in design px. */
export function canvasPoint(canvas: HTMLElement, clientX: number, clientY: number): ViewPoint {
  const rect = canvas.getBoundingClientRect();
  const scale = scaleOf(canvas);
  return { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
}

/** Whether the pointer at (`clientX`, `clientY`) is over the visible part of `scroll`. */
export function overView(scroll: HTMLElement, clientX: number, clientY: number): boolean {
  const rect = scroll.getBoundingClientRect();
  return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
}

/** Scrolls the view while a drag holds the pointer near or past its edge. */
export interface DragScroll {
  follow(clientX: number, clientY: number): void;
  stop(): void;
}

/** A drag's scrolling of `scroll`, telling `scrolled` after each step so the drag follows the grid. */
export function createDragScroll(scroll: HTMLElement, scrolled: () => void): DragScroll {
  let dx = 0;
  let dy = 0;
  let frame = 0;
  const step = (): void => {
    frame = 0;
    if (dx === 0 && dy === 0) return;
    scroll.scrollLeft += dx;
    scroll.scrollTop += dy;
    scrolled();
    frame = requestAnimationFrame(step);
  };
  return {
    follow(clientX, clientY) {
      const rect = scroll.getBoundingClientRect();
      const edge = EDGE_PX * scaleOf(scroll);
      const speed = (at: number, low: number, high: number): number =>
        at < low + edge ? -STEP_PX : at > high - edge ? STEP_PX : 0;
      dx = speed(clientX, rect.left, rect.right);
      dy = speed(clientY, rect.top, rect.bottom);
      if ((dx !== 0 || dy !== 0) && frame === 0) frame = requestAnimationFrame(step);
    },
    stop() {
      dx = 0;
      dy = 0;
      cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}

/** Listen for Esc before anything else on the page while a drag lasts: it cancels the drag and no
 *  window or shell hears it. Returns the way to stop listening. */
export function escapeCancels(cancel: () => void): () => void {
  const listener = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };
  window.addEventListener('keydown', listener, { capture: true });
  return () => window.removeEventListener('keydown', listener, { capture: true });
}
