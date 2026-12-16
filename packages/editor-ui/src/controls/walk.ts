/**
 * Whether the keyboard put the focus on the control inside `root` that a key event reaches. Read when
 * the focus arrives: Chromium matches `:focus-visible` on any key press, even on a control a click
 * focused, so checking it on the key itself would keep the arrows from the map after a click.
 */
export function keyboardFocusWithin(root: HTMLElement): (event: KeyboardEvent) => boolean {
  let byKeyboard = false;
  root.addEventListener('focusin', (event) => {
    byKeyboard = event.target instanceof Element && event.target.matches(':focus-visible');
  });
  return (event) => byKeyboard && event.target instanceof Node && root.contains(event.target);
}

/** The keys that walk a row: an arrow steps to the neighbour, round the ends or stopping at them;
 *  Home and End go to the first and the last. */
const ROW_STEPS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };
const FIRST_KEY = 'Home';
const LAST_KEY = 'End';

/** Where `key` walks a row of `count` controls from control `at`, round the ends unless `wrap` is
 *  off; null for a key that does not walk it. */
export function rowWalk(key: string, at: number, count: number, wrap = true): number | null {
  if (key === FIRST_KEY) return 0;
  if (key === LAST_KEY) return count - 1;
  const step = ROW_STEPS[key];
  if (step === undefined) return null;
  return wrap ? (at + step + count) % count : Math.min(count - 1, Math.max(0, at + step));
}

/** The direction Page Up and Page Down step a list in. */
const PAGE_STEPS: Readonly<Record<string, number>> = { PageUp: -1, PageDown: 1 };
const LINE_STEPS: Readonly<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };

/** Where `key` walks a list of `count` lines from line `at` (-1 for none yet): up and down step to the
 *  neighbour without passing an end, Home and End go to the first and the last, and with `page` lines
 *  in view Page Up and Page Down step that many. Null for a key that does not walk it. */
export function lineWalk(key: string, at: number, count: number, page = 0): number | null {
  if (count === 0) return null;
  if (key === FIRST_KEY) return 0;
  if (key === LAST_KEY) return count - 1;
  const step = page > 0 && key in PAGE_STEPS ? (PAGE_STEPS[key] ?? 0) * page : LINE_STEPS[key];
  return step === undefined ? null : Math.min(count - 1, Math.max(0, at + step));
}

/** A control of a grid: its line and its place in the line. */
export interface GridPlace {
  readonly line: number;
  readonly column: number;
}

/** A key that walks a grid, and whether Ctrl or Cmd was held with it. */
export interface GridKey {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

/**
 * Where `press` walks a list of lines that each hold `columns[line]` controls, from `at` (one tab stop per
 * list, the arrows inside). Left and right step along the line without passing its ends, Home and End go to
 * its first and last control; up and down walk the lines as {@link lineWalk} does, keeping the place in the
 * line as far as the next one reaches; Ctrl + Home and Ctrl + End go to the first control of the first and
 * the last line. Null for a key that does not walk it, or a walk that stays.
 */
export function gridWalk(press: GridKey, at: GridPlace, columns: readonly number[]): GridPlace | null {
  const { key } = press;
  const reach = columns[at.line] ?? 0;
  const whole = press.ctrlKey || press.metaKey;
  if ((key === FIRST_KEY || key === LAST_KEY) && whole) {
    const line = lineWalk(key, at.line, columns.length);
    return line === null ? null : { line, column: 0 };
  }
  if (key === FIRST_KEY || key === LAST_KEY)
    return { line: at.line, column: key === FIRST_KEY ? 0 : reach - 1 };
  const across = ROW_STEPS[key];
  if (across !== undefined) {
    const column = at.column + across;
    return column < 0 || column >= reach ? null : { line: at.line, column };
  }
  if (LINE_STEPS[key] === undefined) return null;
  const line = lineWalk(key, at.line, columns.length);
  const next = line === null ? undefined : columns[line];
  if (line === null || line === at.line || next === undefined || next === 0) return null;
  return { line, column: Math.min(at.column, next - 1) };
}

/**
 * Makes a strip of choices one tab stop: the keyboard enters at the chosen one, and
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
