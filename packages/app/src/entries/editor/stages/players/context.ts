import type { RuleId } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import type { PlayersEdit } from '@open-northland/editor/players';
import { element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { ToastAction } from '../../shell/toast.js';
import type { PlayerChoices } from './choices.js';
import type { PlayersView } from './view.js';

/** The attribute a control's focusable part carries, which finds it again once its part is drawn
 *  anew. */
export const KEY_ATTRIBUTE = 'data-key';

/** What the parts of the Players stage read and do. */
export interface PlayersContext {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly choices: PlayerChoices;
  /** The main map as it stands now. */
  read(): PlayersView;
  /** Put `edit` in place as one undo step; an edit that changes nothing records none. */
  commit(edit: PlayersEdit): void;
  /** Undo the last step, as Ctrl + Z does. */
  undo(): void;
  toast(text: string, action?: ToastAction): void;
  /** Centre the map on node `(hx, hy)`. */
  centreOn(hx: number, hy: number): void;
  /** Open rule `rule` in Reguły, leaving the way back here. */
  openRule(rule: RuleId): void;
}

/** Hand the keyboard to the control of `key` inside `root`, or to `fallback` without one. */
export function focusKey(root: HTMLElement, key: string, fallback: HTMLElement): void {
  (root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${key}"]`) ?? fallback).focus({
    preventScroll: false,
  });
}

/** The key of the control holding the keyboard inside `root`, to find it again once `root` is drawn
 *  anew; null while the keyboard is elsewhere. */
export function focusedKey(root: HTMLElement): string | null {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && root.contains(focused)
    ? focused.getAttribute(KEY_ATTRIBUTE)
    : null;
}

/** A quiet line of words that says what a part does. */
export function noteLine(text: string): HTMLElement {
  const line = element('p', 'editor-note');
  write(line, text);
  return line;
}

/** A switch beside its name, with the line under the name that says what it does. */
export function switchRow(
  name: string,
  note: string,
  toggle: HTMLElement,
): { readonly row: HTMLElement; readonly note: HTMLElement } {
  const row = element('div', 'editor-players__flag');
  const words = element('span', '');
  const caption = element('span', 'editor-players__flagname');
  write(caption, name);
  const line = element('small', 'editor-note');
  write(line, note);
  words.append(caption, line);
  row.append(words, toggle);
  return { row, note: line };
}
