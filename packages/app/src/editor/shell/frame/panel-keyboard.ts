/**
 * A press on the map takes the keyboard from the stage's panel; once the button is up `panel` holds it,
 * never the page, so Tab goes on from the panel and the arrows still pan. `holds()` says whether the
 * panel takes it now: its stage is open and nothing else waits for the keyboard. A press while the
 * panel itself holds the keyboard leaves it there, which spares the page restyling for a blur and a
 * focus on every click; a control holding it lets it go as before.
 */
export function keepKeyboardOnPanel(
  canvas: HTMLElement,
  panel: HTMLElement,
  holds: () => boolean,
  signal: AbortSignal,
): void {
  panel.tabIndex = -1;
  canvas.addEventListener(
    'mousedown',
    (event) => {
      if (holds() && document.activeElement === panel) event.preventDefault();
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerup',
    () => {
      const held = document.activeElement;
      if (holds() && (held === null || held === document.body)) panel.focus({ preventScroll: true });
    },
    { signal },
  );
}
