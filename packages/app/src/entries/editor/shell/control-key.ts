/** The attribute a control's focusable part carries, which finds it again in a part drawn anew. */
export const KEY_ATTRIBUTE = 'data-key';

/** The key of the control holding the keyboard inside `root`, to find it again once `root` is drawn
 *  anew; null while the keyboard is elsewhere. */
export function focusedKey(root: HTMLElement): string | null {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && root.contains(focused)
    ? focused.getAttribute(KEY_ATTRIBUTE)
    : null;
}

/** Hand the keyboard to the control of `key` inside `root`, or to `fallback` without one. */
export function focusKey(root: HTMLElement, key: string, fallback: HTMLElement): void {
  (root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`) ?? fallback).focus();
}
