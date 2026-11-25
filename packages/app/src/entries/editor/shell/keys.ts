import { isFieldKey } from '../../../hud/hotkeys.js';

/** What a key asks of the shell (UI.md "Keyboard"). */
export type ShellKey = 'undo' | 'redo' | 'flatView' | 'mapPane' | 'help' | 'escape';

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
 * F1 and Esc reach the shell from anywhere.
 */
export function shellKeyOf(event: KeyboardEvent): ShellKey | null {
  if (event.key === 'F1') return 'help';
  if (event.key === 'Escape') return 'escape';
  if (event.altKey || isFieldKey(event)) return null;
  const letter = letterOf(event);
  if (event.ctrlKey || event.metaKey) {
    if (letter === UNDO_LETTER) return event.shiftKey ? 'redo' : 'undo';
    if (letter === REDO_LETTER && !event.shiftKey) return 'redo';
    return null;
  }
  if (event.shiftKey) return null;
  if (letter === FLAT_VIEW_LETTER) return 'flatView';
  if (letter === MAP_PANE_LETTER) return 'mapPane';
  return null;
}
