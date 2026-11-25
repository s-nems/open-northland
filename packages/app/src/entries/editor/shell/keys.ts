import { isFieldKey } from '../../../hud/hotkeys.js';

/** What a key asks of the shell (UI.md "Keyboard"). */
export type ShellKey =
  | 'undo'
  | 'redo'
  | 'flatView'
  | 'mapPane'
  | 'help'
  | 'escape'
  | 'nextProblem'
  | 'previousProblem';

/** The shell's letters; a stage's tool letters never reuse them. */
const FLAT_VIEW_LETTER = 'v';
const MAP_PANE_LETTER = 'm';
const UNDO_LETTER = 'z';
const REDO_LETTER = 'y';

const LATIN_LETTER = /^[a-z]$/i;
const LETTER_CODE_PREFIX = 'Key';

/** The letter a key types, or on a layout without Latin letters the letter printed on its key. */
function letterOf(event: KeyboardEvent): string | null {
  if (LATIN_LETTER.test(event.key)) return event.key.toLowerCase();
  if (event.code.startsWith(LETTER_CODE_PREFIX))
    return event.code.slice(LETTER_CODE_PREFIX.length).toLowerCase();
  return null;
}

/**
 * The shell's answer for a key, or null for a key it leaves to the focused control, the camera or a
 * stage. Cmd stands for Ctrl on a Mac. Inside a text field undo, redo and the letters are the field's;
 * F1, F8 and Esc reach the shell from anywhere. Holding a toggle's key switches it once; a held F8
 * walks on.
 */
export function shellKeyOf(event: KeyboardEvent): ShellKey | null {
  if (event.key === 'F1') return event.repeat ? null : 'help';
  if (event.key === 'Escape') return 'escape';
  if (event.key === 'F8' && !(event.ctrlKey || event.metaKey || event.altKey)) {
    return event.shiftKey ? 'previousProblem' : 'nextProblem';
  }
  if (event.altKey || isFieldKey(event)) return null;
  const letter = letterOf(event);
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
