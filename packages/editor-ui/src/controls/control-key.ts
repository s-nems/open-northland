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

const STEP = '.';
/** The fewest steps that name a list, as `unit.stock` of `unit.stock.wood.remove`; a shorter key has no rows. */
const LIST_STEPS = 2;
const ROW_NUMBER = /^\d+$/;

/** The key of a row's control without the row, which the same control of its list's other rows shares: the
 *  row is the key's number at its end (`unit.links.remove.0`), else the step before its last
 *  (`unit.stock.wood.remove`). Null for a key of no row. */
function columnOf(key: string): string | null {
  const steps = key.split(STEP);
  const row = ROW_NUMBER.test(steps.at(-1) ?? '') ? steps.length - 1 : steps.length - 2;
  return row < LIST_STEPS ? null : steps.map((step, at) => (at === row ? '' : step)).join(STEP);
}

/** The keys that take the keyboard from the control of `key` once it is gone, `before` the ones drawn with
 *  it: the control it belonged to, as a field whose reset went; then its own like in the rows after it and,
 *  the nearest first, before it. Never another control, which the same press would set off unasked. */
function heirsOf(before: readonly string[], key: string): string[] {
  const owner = key.split(STEP).slice(0, -1).join(STEP);
  const column = columnOf(key);
  const alike = (keys: readonly string[]): string[] =>
    column === null ? [] : keys.filter((each) => columnOf(each) === column);
  const at = before.indexOf(key);
  return [owner, ...alike(before.slice(at + 1)), ...alike(before.slice(0, at)).reverse()];
}

/**
 * Run `draw`, which draws the controls of `root` anew, and hand the keyboard back to the control it was on.
 * Where that one went, as a removed row's button does, the same control of the next row takes it, and
 * `root` where no row is left. A keyboard elsewhere stays where it is.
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
  if (key !== null) focusFirstKey(root, [key, ...heirsOf(before, key)], root);
}

/** Hand the keyboard to the control of `key` inside `root`, or to `fallback` without one. */
export function focusKey(root: HTMLElement, key: string, fallback: HTMLElement): void {
  (root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`) ?? fallback).focus();
}
