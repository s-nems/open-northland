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

/** Hand the keyboard to the first control of `keys` inside `root` that takes it, a disabled button
 *  passed over, or to `fallback` without one. */
export function focusFirstKey(root: HTMLElement, keys: readonly string[], fallback: HTMLElement): void {
  for (const key of keys) {
    const control = root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`);
    if (control !== null && !(control instanceof HTMLButtonElement && control.disabled)) {
      control.focus();
      return;
    }
  }
  fallback.focus();
}

/** The steps of a key two controls share where they belong to one part: `unit.links` of `unit.links.work`. */
const PART_STEPS = 2;
const STEP = '.';

/** The keys of `keys` that belong to the part of `key`, the ones sharing most of it first and of those
 *  the nearest. */
function nearestKeys(keys: readonly string[], key: string): string[] {
  const steps = key.split(STEP);
  const at = keys.indexOf(key);
  return keys
    .map((each, place) => {
      const held = each.split(STEP);
      const differs = steps.findIndex((step, index) => step !== held[index]);
      return { key: each, shared: differs < 0 ? steps.length : differs, away: Math.abs(place - at) };
    })
    .filter((each) => each.shared >= PART_STEPS)
    .sort((a, b) => b.shared - a.shared || a.away - b.away)
    .map((each) => each.key);
}

/**
 * Run `draw`, which draws the controls of `root` anew, and hand the keyboard back to the control it was on.
 * Where that one went, as a removed row's button does, the nearest control left of its part takes it, and
 * `root` where the whole part went. A keyboard elsewhere stays where it is.
 */
export function keepingKeyFocus(root: HTMLElement, draw: () => void): void {
  const key = focusedKey(root);
  const before =
    key === null
      ? []
      : [...root.querySelectorAll(`[${KEY_ATTRIBUTE}]`)].flatMap(
          (each) => each.getAttribute(KEY_ATTRIBUTE) ?? [],
        );
  draw();
  if (key !== null) focusFirstKey(root, nearestKeys(before, key), root);
}

/** Hand the keyboard to the control of `key` inside `root`, or to `fallback` without one. */
export function focusKey(root: HTMLElement, key: string, fallback: HTMLElement): void {
  (root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`) ?? fallback).focus();
}
