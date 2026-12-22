/**
 * Joins the two events a browser tells the right button pressed beside a held left one by: a move with
 * both buttons, then a menu press. A tool that takes its drag back on the move calls what this returns, and
 * the menu press that follows does nothing more, so one press steps back once.
 */
export function joinRightPress(canvas: HTMLCanvasElement, signal: AbortSignal): () => void {
  let joined = false;
  // A press with no other button held is a press of its own.
  canvas.addEventListener('pointerdown', () => (joined = false), { signal, capture: true });
  canvas.addEventListener(
    'contextmenu',
    (event) => {
      if (!joined) return;
      joined = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { signal, capture: true },
  );
  return () => {
    joined = true;
  };
}
