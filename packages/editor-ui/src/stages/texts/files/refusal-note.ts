import { GLYPH } from '@open-northland/ui/icons';
import { button, element, write } from '@open-northland/ui/parts/dom';

/** The note of files refused: why, a line each, and the button that takes it away. */
export interface RefusalNote {
  readonly element: HTMLElement;
  /** Say `reasons`, the button under the words `dismiss`. */
  say(reasons: readonly string[], dismiss: string): void;
}

export function createRefusalNote(className: string, dismissed: () => void): RefusalNote {
  const root = element('div', `editor-files__error ${className}`);
  root.setAttribute('role', 'alert');
  const list = element('ul', 'editor-files__errorlist');
  const dismiss = button('on-button');
  dismiss.addEventListener('click', dismissed);
  root.append(element('span', 'editor-files__errorglyph', GLYPH.warning), list, dismiss);
  return {
    element: root,
    say(reasons, word) {
      list.replaceChildren(
        ...reasons.map((reason) => {
          const item = element('li', '');
          write(item, reason);
          return item;
        }),
      );
      write(dismiss, word);
    },
  };
}
