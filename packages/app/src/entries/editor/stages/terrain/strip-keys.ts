import { keyboardFocusWithin, rowWalk } from '../../shell/keys.js';

/**
 * Makes a strip of choices one tab stop (UI.md "Keyboard"): the keyboard enters at the chosen one, and
 * the arrows, Home and End move to a neighbour and choose it. Returns what to call after the strip's
 * choice changed.
 */
export function walkStripWithArrows(strip: HTMLElement): () => void {
  const choices = (): HTMLButtonElement[] => [...strip.querySelectorAll('button')];
  const sync = (): void => {
    for (const choice of choices()) choice.tabIndex = choice.getAttribute('aria-pressed') === 'true' ? 0 : -1;
  };
  // A choice the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(strip);
  strip.addEventListener('keydown', (event) => {
    const all = choices();
    const at = event.target instanceof HTMLButtonElement ? all.indexOf(event.target) : -1;
    if (at < 0 || !keyboardFocused(event)) return;
    const next = all[rowWalk(event.key, at, all.length) ?? -1];
    if (next === undefined) return;
    event.preventDefault();
    next.click();
    next.focus();
  });
  return sync;
}
