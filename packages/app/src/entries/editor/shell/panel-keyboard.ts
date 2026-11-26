/**
 * A press on the map takes the keyboard from the stage's panel; once the button is up `panel` holds it,
 * never the page, so Tab goes on from the panel and the arrows still pan. `holds()` says whether the
 * panel takes it now: its stage is open and nothing else waits for the keyboard.
 */
export function keepKeyboardOnPanel(
  canvas: HTMLElement,
  panel: HTMLElement,
  holds: () => boolean,
  signal: AbortSignal,
): void {
  panel.tabIndex = -1;
  canvas.addEventListener(
    'pointerup',
    () => {
      const held = document.activeElement;
      if (holds() && (held === null || held === document.body)) panel.focus({ preventScroll: true });
    },
    { signal },
  );
}
