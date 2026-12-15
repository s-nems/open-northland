/**
 * A press on the map takes the keyboard from the stage's panel; once the button is up `panel` holds it,
 * never the page, so Tab goes on from the panel and the arrows still pan. `holds()` says whether the
 * panel takes it now: its stage is open and nothing else waits for the keyboard. A press while the
 * panel itself holds the keyboard leaves it there, sparing the page a blur and a focus on every click.
 * A panel whose focus ring is `drawn` lets it go where its ring differs from the one the browser gave
 * it when a press last handed the keyboard back, or none is noted, so a press leaves the ring the
 * browser decides for a panel focused after a press.
 */
export function keepKeyboardOnPanel(
  canvas: HTMLElement,
  panel: HTMLElement,
  holds: () => boolean,
  ring: 'drawn' | 'hidden',
  signal: AbortSignal,
): void {
  panel.tabIndex = -1;
  /** Whether the panel showed its ring when a press last gave it the keyboard back; null once the
   *  keyboard left it or a press on it may have changed what the browser decides. */
  let ringAfterPress: boolean | null = null;
  /** A press let the keyboard go from the panel, and the next focus tells where it went. */
  let letGo = false;
  const forget = (): void => {
    ringAfterPress = null;
  };
  panel.addEventListener('blur', forget, { signal });
  panel.addEventListener('mousedown', forget, { signal });
  // The panel takes the keyboard back from the press itself or from what the press selected.
  document.addEventListener(
    'focusin',
    (event) => {
      if (!letGo) return;
      letGo = false;
      if (event.target === panel) ringAfterPress = panel.matches(':focus-visible');
    },
    { capture: true, signal },
  );
  canvas.addEventListener(
    'mousedown',
    (event) => {
      if (!holds() || document.activeElement !== panel) return;
      if (ring === 'hidden' || ringAfterPress === panel.matches(':focus-visible')) event.preventDefault();
      else letGo = true;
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
