import { vi } from 'vitest';

/**
 * Make `:focus-visible` say how the next focus arrives, which jsdom cannot tell: it matches the focused
 * element for the keyboard and nothing for a click. Every other selector matches as jsdom matches it.
 * Call it before the focus moves; undo with `vi.restoreAllMocks()`.
 */
export function focusArrivesBy(how: 'keyboard' | 'click'): void {
  const matches = Element.prototype.matches;
  vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    if (selector === ':focus-visible') return how === 'keyboard' && this === document.activeElement;
    return matches.call(this, selector);
  });
}

/** Press `key` on the focused element; whether the page took it from the browser. */
export function pressOnFocus(key: string): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event.defaultPrevented;
}
