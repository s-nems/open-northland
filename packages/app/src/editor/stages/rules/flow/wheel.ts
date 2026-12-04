import type { ViewPoint } from './view.js';

/** Editor design values: the zoom's growth per px of the wheel's travel, which follows a trackpad's
 *  pinch, and the most travel one wheel event counts, so a mouse's notch zooms one step. */
const ZOOM_PER_PX = 0.01;
const MOST_PX = 20;
/** The px a line of a wheel event that counts in lines or pages stands for. */
const LINE_PX = 16;

/** The factor the wheel's travel `deltas`, in px per event, zooms by: in for a travel up. */
export function wheelFactor(deltas: readonly number[]): number {
  let travel = 0;
  for (const delta of deltas) travel += Math.max(-MOST_PX, Math.min(MOST_PX, delta));
  return Math.exp(-travel * ZOOM_PER_PX);
}

/** Ctrl or Cmd with the wheel over `scroll`, as a trackpad's pinch sends it, zooms round the pointer
 *  once a frame, telling `zoomBy` the factor and the pointer's point of the view in scroll px; the
 *  plain wheel scrolls. Returns the way to stop a zoom waiting for its frame. */
export function watchWheelZoom(
  scroll: HTMLElement,
  zoomBy: (factor: number, anchor: ViewPoint) => void,
): () => void {
  let deltas: number[] = [];
  let anchor: ViewPoint = { x: 0, y: 0 };
  let frame = 0;
  scroll.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      deltas.push(event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : event.deltaY * LINE_PX);
      const rect = scroll.getBoundingClientRect();
      const scale = rect.width / scroll.offsetWidth || 1;
      anchor = { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const factor = wheelFactor(deltas);
        deltas = [];
        zoomBy(factor, anchor);
      });
    },
    { passive: false },
  );
  return () => {
    cancelAnimationFrame(frame);
    frame = 0;
    deltas = [];
  };
}
