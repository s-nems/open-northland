import type { FolderId } from '@open-northland/data/map-format';
import { keyboardFocusWithin, letterOf, lineWalk } from '../../../shell/keys.js';
import type { ListItem } from '../layout.js';
import type { RuleListEvents } from './list.js';

/** On a heading the right arrow unfolds its folder and the left one folds it. */
const FOLD_KEYS: Readonly<Record<string, boolean>> = { ArrowRight: true, ArrowLeft: false };
/** With Alt, the keys that move a rule one place. */
const MOVE_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };
/** The keys that step a line, with which Shift takes the rules it passes into the selection. */
const STEPS = new Set(['ArrowDown', 'ArrowUp']);
export const DELETE_KEY = 'Delete';
export const RENAME_KEY = 'F2';
export const ALL_LETTER = 'a';
/** With Ctrl, the letter that duplicates rules, as the Obiekty stage duplicates objects. */
export const DUPLICATE_LETTER = 'd';
/** The duplicate shortcut as the keyboard prints it, which the tips name. */
export const DUPLICATE_KEYS = `Ctrl + ${DUPLICATE_LETTER.toUpperCase()}`;

export interface ListKeysDeps {
  readonly events: Pick<RuleListEvents, 'rule' | 'folder' | 'pickAll' | 'duplicate' | 'delete' | 'step'>;
  /** The lines laid out, in order. */
  readonly items: () => readonly ListItem[];
  /** The place of the line the keyboard stands on; -1 for none. */
  readonly at: () => number;
  /** Put the keyboard on line `index`, scrolled into view. */
  readonly walkTo: (index: number) => void;
  /** Put folder `id`'s name in a field, the keyboard in it. */
  readonly rename: (id: FolderId) => void;
}

/** The keys of the list's `lines`, on the line the keyboard stands on. */
export function listKeys(lines: HTMLElement, deps: ListKeysDeps): void {
  const { events } = deps;
  // A line the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(lines);
  lines.addEventListener('keydown', (event) => {
    // A folder's name field keeps its own keys.
    if (event.target instanceof HTMLInputElement) return;
    const items = deps.items();
    const at = deps.at();
    const here = items[at];
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === ALL_LETTER) {
      event.preventDefault();
      events.pickAll();
      return;
    }
    const ctrl = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
    if (ctrl && letterOf(event) === DUPLICATE_LETTER && here?.kind === 'rule') {
      event.preventDefault();
      if (!event.repeat) events.duplicate(here.rule);
      return;
    }
    if (event.key === DELETE_KEY && here !== undefined) {
      event.preventDefault();
      events.delete(here.kind === 'rule' ? { rule: here.rule } : { folder: here.folder });
      return;
    }
    const by = event.altKey && !event.ctrlKey && !event.metaKey ? MOVE_KEYS[event.key] : undefined;
    if (by !== undefined && here?.kind === 'rule') {
      event.preventDefault();
      events.step(here.rule, by);
      return;
    }
    if (event.key === RENAME_KEY && here?.kind === 'folder') {
      event.preventDefault();
      deps.rename(here.folder);
      return;
    }
    if (!keyboardFocused(event)) return;
    const unfold = FOLD_KEYS[event.key];
    if (unfold !== undefined && here?.kind === 'folder') {
      event.preventDefault();
      events.folder(here.folder, unfold);
      return;
    }
    const target = lineWalk(event.key, at, items.length);
    if (target === null || items[target] === undefined) return;
    event.preventDefault();
    const goes = items[target];
    if (event.shiftKey && STEPS.has(event.key)) {
      if (here?.kind === 'rule') events.rule(here.rule, 'add');
      if (goes?.kind === 'rule') events.rule(goes.rule, 'add');
    }
    deps.walkTo(target);
  });
}
