import type { NewBlock } from '@open-northland/editor/texts';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setHidden,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';

type BlocksWords = EditorMessages['texts']['pages']['blocks'];

/** What a „+” adds: a block of its own, or a picture or a recording that waits for its file. */
export type AddedBlock = NewBlock | 'picture' | 'voice';

export interface BlockAdder {
  readonly element: HTMLElement;
  /** Offer `kinds`, its words for the place before a block or at the page's end. */
  show(kinds: readonly AddedBlock[], last: boolean): void;
  /** Put the keyboard on the „+”, closing the choice. */
  focus(): void;
}

/**
 * A quiet „+” between two blocks of a page or after the last one. A press opens a row of the kinds it
 * adds in place of it, the keyboard on the first; a choice adds that block, and Esc or „Anuluj” closes
 * the row with the keyboard back on the „+”.
 */
export function createBlockAdder(words: BlocksWords, add: (kind: AddedBlock) => void): BlockAdder {
  const root = element('div', 'editor-pages__adder');
  const open = button('editor-pages__add', GLYPH.plus);
  const choices = element('div', 'editor-pages__choices');
  choices.setAttribute('role', 'group');
  setAttribute(choices, 'aria-label', words.addLabel);
  setHidden(choices, true);
  const cancel = button('on-button editor-pages__choice');
  write(cancel, words.addCancel);
  root.append(open, choices);
  let offered: readonly AddedBlock[] = [];
  /** Each kind's button, kept so a redraw keeps the keyboard on it. */
  const kinds = new Map<AddedBlock, HTMLButtonElement>();
  const kindButton = (kind: AddedBlock): HTMLButtonElement => {
    const known = kinds.get(kind);
    if (known !== undefined) return known;
    const made = button('on-button editor-pages__choice');
    write(made, words.adds[kind]);
    made.addEventListener('click', () => {
      close();
      add(kind);
    });
    kinds.set(kind, made);
    return made;
  };
  const close = (): void => {
    setHidden(choices, true);
    setHidden(open, false);
    root.dataset.open = 'false';
  };
  open.addEventListener('click', () => {
    setHidden(open, true);
    setHidden(choices, false);
    root.dataset.open = 'true';
    kindButton(offered[0] ?? 'body').focus();
  });
  cancel.addEventListener('click', () => {
    close();
    open.focus();
  });
  choices.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
    open.focus();
  });
  return {
    element: root,
    show(next, last) {
      offered = next;
      setHidden(root, next.length === 0);
      const label = last ? words.addEnd : words.addHere;
      setAttribute(open, 'aria-label', label);
      setTip(open, label);
      setChildren(choices, [...next.map(kindButton), cancel]);
    },
    focus() {
      close();
      open.focus();
    },
  };
}
