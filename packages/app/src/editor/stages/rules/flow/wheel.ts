import type { ViewPoint } from './view.js';

/** Editor design value: the wheel's travel with Ctrl or Cmd held that steps one zoom level. */
const WHEEL_STEP = 100;

/** Ctrl or Cmd with the wheel over `scroll` zooms round the pointer, telling `zoom` the step, out (1)
 *  or in (-1), and the pointer's point of the view; the plain wheel scrolls. */
export function watchWheelZoom(scroll: HTMLElement, zoom: (step: 1 | -1, anchor: ViewPoint) => void): void {
  let wheeled = 0;
  scroll.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      wheeled += event.deltaY;
      if (Math.abs(wheeled) < WHEEL_STEP) return;
      const step = wheeled > 0 ? 1 : -1;
      wheeled = 0;
      const rect = scroll.getBoundingClientRect();
      const scale = rect.width / scroll.offsetWidth || 1;
      zoom(step, { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale });
    },
    { passive: false },
  );
}
