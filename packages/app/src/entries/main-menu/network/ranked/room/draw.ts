/** How long the draw is shown, and how much of it passes over the pool before the drawn map stands out.
 *  Design values: long enough to see that a draw happened, short enough to wait for. */
export const DRAW_MS = 2600;
export const DRAW_PASS_MS = 1700;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

/** The time the draw of a map takes on the screen. The relay has long drawn it. */
export function mapDraw(onDone: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  function stop(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }
  function finish(): void {
    if (timer === null) return;
    stop();
    onDone();
  }
  return {
    /** Whether the draw is still being shown. */
    get running(): boolean {
      return timer !== null;
    },
    /** Not for a player who asks for no motion. */
    start(): void {
      stop();
      if (window.matchMedia?.(REDUCED_MOTION).matches !== true) timer = setTimeout(finish, DRAW_MS);
    },
    finish,
    dispose: stop,
  };
}
