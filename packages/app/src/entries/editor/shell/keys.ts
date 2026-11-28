import { isFieldKey } from '../../../hud/hotkeys.js';
import { showsStored, typedOver } from './stored-text.js';

/** What a key asks of the shell. */
export type ShellKey =
  | 'undo'
  | 'redo'
  | 'flatView'
  | 'mapPane'
  | 'help'
  | 'play'
  | 'save'
  | 'escape'
  | 'nextProblem'
  | 'previousProblem';

/** The shell's letters; a stage's tool letters never reuse them. */
export const FLAT_VIEW_LETTER = 'v';
const MAP_PANE_LETTER = 'm';
export const SAVE_LETTER = 's';
export const UNDO_LETTER = 'z';
export const REDO_LETTER = 'y';
/** The shell's keys that reach it from anywhere. */
export const HELP_KEY = 'F1';
export const PLAY_KEY = 'F5';
export const PROBLEM_KEY = 'F8';
export const ESCAPE_KEY = 'Escape';

const LATIN_LETTER = /^[a-z]$/i;
const LETTER_CODE_PREFIX = 'Key';

/** The letter a key types, or on a layout without Latin letters the letter printed on its key. */
export function letterOf(event: KeyboardEvent): string | null {
  if (LATIN_LETTER.test(event.key)) return event.key.toLowerCase();
  if (event.code.startsWith(LETTER_CODE_PREFIX))
    return event.code.slice(LETTER_CODE_PREFIX.length).toLowerCase();
  return null;
}

/** Whether a text field holds typing it has not committed. */
export type FieldTyping = (field: EventTarget | null) => boolean;

/**
 * Which text fields hold typing they have not committed: input since the field took the focus or last
 * committed with a change event, and in a field of a stored map text only while it holds another text
 * than the map's, so Esc that put the map's text back leaves none. Watches until `signal` aborts.
 */
export function watchFieldTyping(root: Window, signal: AbortSignal): FieldTyping {
  const typed = new WeakSet<EventTarget>();
  const options = { capture: true, signal };
  root.addEventListener('input', (event) => event.target !== null && typed.add(event.target), options);
  const settle = (event: Event): void => {
    if (event.target !== null) typed.delete(event.target);
  };
  root.addEventListener('change', settle, options);
  root.addEventListener('focusin', settle, options);
  return (field) => {
    if (field === null || !typed.has(field)) return false;
    const stored =
      (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && showsStored(field);
    return !stored || typedOver(field);
  };
}

/**
 * The shell's answer for a key, or null for a key it leaves to the focused control, the camera or a
 * stage, or to an input method composing text. Cmd stands for Ctrl on a Mac. Inside a text field the
 * letters are the field's, and so are undo and redo while the field holds typing it has not committed
 * (`typing`): its typing first, then the editor's steps. F1, F5, F8, Esc and Ctrl+S reach the shell
 * from anywhere; F5 with any modifier, since the browser's own would reload the page.
 * A held key that toggles or walks acts once.
 */
export function shellKeyOf(event: KeyboardEvent, typing: FieldTyping): ShellKey | null {
  if (event.isComposing) return null;
  if (event.key === HELP_KEY) return event.repeat ? null : 'help';
  if (event.key === PLAY_KEY) return 'play';
  if (event.key === ESCAPE_KEY) return 'escape';
  if (event.key === PROBLEM_KEY) {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return null;
    return event.shiftKey ? 'previousProblem' : 'nextProblem';
  }
  if (event.altKey) return null;
  const letter = letterOf(event);
  // The browser's own Ctrl+S would save the page, so the key is the editor's wherever the focus is.
  if ((event.ctrlKey || event.metaKey) && letter === SAVE_LETTER) return event.shiftKey ? null : 'save';
  const steps = (event.ctrlKey || event.metaKey) && (letter === UNDO_LETTER || letter === REDO_LETTER);
  if (isFieldKey(event) && (!steps || typing(event.target))) return null;
  if (event.ctrlKey || event.metaKey) {
    if (letter === UNDO_LETTER) return event.shiftKey ? 'redo' : 'undo';
    if (letter === REDO_LETTER && !event.shiftKey) return 'redo';
    return null;
  }
  if (event.shiftKey || event.repeat) return null;
  if (letter === FLAT_VIEW_LETTER) return 'flatView';
  if (letter === MAP_PANE_LETTER) return 'mapPane';
  return null;
}

/** What the shell's keys do. A popover open takes every key but help, save and Esc; an armed map gives way
 *  to Esc, which cancels it, and to undo and redo, which cancel it before they step unless it is
 *  continuous. */
export interface ShellKeyActions {
  readonly openPopover: () => { close(): void } | undefined;
  readonly armed: () => { close(): void; readonly continuous: boolean } | null;
  /** Esc that nothing nearer took, pressed on `target`: the next rung of the ladder. */
  readonly escape: (target: EventTarget | null) => void;
  readonly help: () => void;
  readonly save: () => void;
  readonly play: () => void;
  readonly travel: (direction: 'undo' | 'redo') => void;
  readonly walk: (direction: 1 | -1) => void;
  readonly flatView: () => void;
  readonly mapPane: () => void;
  /** Whether the editor is held still, as while a copy saves: then no key of the shell answers. */
  readonly held: () => boolean;
}

/** Answer a keydown on the window as the shell's keys say. */
export function handleShellKey(event: KeyboardEvent, actions: ShellKeyActions, typing: FieldTyping): void {
  const key = shellKeyOf(event, typing);
  if (key === null) return;
  if (actions.held()) {
    event.preventDefault();
    return;
  }
  const open = actions.openPopover();
  if (key === 'escape') {
    // Esc undoes the innermost thing only: a control that answered it itself, as a search field emptying
    // its text or a stroke taken back, keeps it; then a popover, a dialog or an armed pick closes; then
    // the shell's ladder goes on.
    if (event.defaultPrevented) return;
    const inner = open ?? actions.armed();
    if (inner === null || inner === undefined) actions.escape(event.target);
    else inner.close();
    return;
  }
  event.preventDefault();
  if (key === 'help') actions.help();
  else if (key === 'save') {
    if (!event.repeat) actions.save();
  } else if (open !== undefined) return;
  else if (key === 'play') {
    // A dialog asking something answers first; a held key starts once.
    const inDialog = event.target instanceof Element && event.target.closest('dialog') !== null;
    if (!event.repeat && !inDialog) actions.play();
  } else if (key === 'undo' || key === 'redo') {
    // A continuous pick steps through what it made and goes on; any other pick ends first.
    const armed = actions.armed();
    if (armed?.continuous !== true) armed?.close();
    actions.travel(key);
  } else if (key === 'nextProblem' || key === 'previousProblem') actions.walk(key === 'nextProblem' ? 1 : -1);
  else if (key === 'flatView') actions.flatView();
  else actions.mapPane();
}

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

/** The keys that walk a tab row: an arrow steps to the neighbour, round the ends; Home and End go to
 *  the first and the last. */
const ROW_STEPS: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };
const FIRST_KEY = 'Home';
const LAST_KEY = 'End';

/** Where `key` walks a row of `count` tabs from tab `at`; null for a key that does not walk it. */
export function rowWalk(key: string, at: number, count: number): number | null {
  if (key === FIRST_KEY) return 0;
  if (key === LAST_KEY) return count - 1;
  const step = ROW_STEPS[key];
  return step === undefined ? null : (at + step + count) % count;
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
