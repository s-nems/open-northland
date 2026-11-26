import { button, element, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';

/** The line under a text field of a rule while other places name the same text. */
export interface SharedTextLine {
  readonly element: HTMLElement;
  /** Say it for a text `places` places name, the field's own among them; none for one. */
  show(places: number): void;
}

/**
 * The line under a rule's text, the objective's or a slot's, that says how many other places show the
 * same text, so an edit changes them all, and „Użyj osobnego tekstu”, which gives this place a copy
 * of its own through `own`.
 */
export function createSharedTextLine(
  words: EditorMessages['rules']['opened']['shared'],
  own: () => void,
): SharedTextLine {
  const root = element('p', 'editor-note editor-shared');
  const said = element('span', '');
  const separate = button('editor-link');
  write(separate, words.own);
  setTip(separate, words.ownTip);
  separate.addEventListener('click', own);
  root.append(said, ' ', separate);
  return {
    element: root,
    show(places) {
      const others = places - 1;
      setHidden(root, others < 1);
      if (others >= 1)
        write(said, formatMessage(pluralForm(others, words.line, bcp47Tag()), { count: others }));
    },
  };
}
