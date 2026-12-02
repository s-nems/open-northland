/** A wheel that sizes the brush steps at most once in this long, in ms, so a touchpad's stream of small
 *  events walks the sizes at a readable pace while a notched wheel still steps once a notch. An editor
 *  design value. */
const STEP_GAP_MS = 60;

export interface BrushWheelDeps {
  readonly canvas: HTMLCanvasElement;
  /** Whether the wheel toggle gives the wheel to the brush's size. */
  readonly sizes: () => boolean;
  /** Whether the open stage has a tool with a brush armed, whose size the wheel may change. */
  readonly brushed: () => boolean;
  /** One step of the armed brush, larger (1) or smaller (-1). */
  readonly resize: (direction: 1 | -1) => void;
}

/**
 * The wheel over the map sizes the armed brush, a step a notch, where the wheel toggle says so, and with
 * Alt held where it says to zoom; else it stays the camera's zoom. It hears the wheel before the camera
 * does and keeps from it what it takes.
 */
export function watchBrushWheel(deps: BrushWheelDeps, signal: AbortSignal): void {
  let steppedAt = Number.NEGATIVE_INFINITY;
  window.addEventListener(
    'wheel',
    (event) => {
      if (event.target !== deps.canvas || deps.sizes() === event.altKey || !deps.brushed()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      // Some systems turn a held modifier's wheel sideways.
      const delta = event.deltaY !== 0 ? event.deltaY : event.deltaX;
      if (delta === 0 || event.timeStamp - steppedAt < STEP_GAP_MS) return;
      steppedAt = event.timeStamp;
      // The wheel rolled away from the author, as it zooms in, widens the brush.
      deps.resize(delta < 0 ? 1 : -1);
    },
    { capture: true, passive: false, signal },
  );
}
