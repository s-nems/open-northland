import { button, element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { messages } from '../../../i18n/index.js';

type HelpRow = keyof EditorMessages['shell']['helpRows'];

/** The help's tables (UI.md "Keyboard", "Mouse"): only what the editor does today. */
const MOUSE_ROWS: readonly HelpRow[] = ['drag', 'edge', 'wheel', 'minimap'];
const KEY_ROWS: readonly HelpRow[] = [
  'undo',
  'arrows',
  'zoom',
  'flat',
  'pane',
  'help',
  'play',
  'problems',
  'escape',
];

function table(words: EditorMessages['shell'], rows: readonly HelpRow[]): HTMLElement {
  const body = element('tbody', '');
  for (const row of rows) {
    const line = element('tr', '');
    const keys = element('th', '');
    keys.setAttribute('scope', 'row');
    const key = element('kbd', 'on-key');
    write(key, words.helpRows[row].keys);
    keys.append(key);
    const does = element('td', '');
    write(does, words.helpRows[row].does);
    line.append(keys, does);
    body.append(line);
  }
  const keyTable = element('table', 'editor-keys');
  keyTable.append(body);
  return keyTable;
}

function section(title: string): HTMLElement {
  const heading = element('h3', 'on-section');
  write(heading, title);
  return heading;
}

/** „Wróć do menu”, the game's own words for leaving to its main menu. */
export function menuButton(onLeave: () => void): HTMLButtonElement {
  const leave = button('on-button editor-leave');
  write(leave, messages().hud.returnToMenu);
  leave.addEventListener('click', onLeave);
  return leave;
}

/** Fill the help popover (F1): the mouse, the keys, and the way back to the game's menu. */
export function fillHelp(body: HTMLElement, words: EditorMessages['shell'], onLeave: () => void): void {
  const note = element('p', 'editor-note');
  write(note, words.helpNote);
  body.append(
    section(words.helpMouse),
    table(words, MOUSE_ROWS),
    section(words.helpKeys),
    table(words, KEY_ROWS),
    note,
    menuButton(onLeave),
  );
}
