import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { noteLine } from '../controls/note.js';

/** How long a copy button says it copied. */
const COPIED_MS = 1600;

/** A block of code to paste with its copy button; a copy the page may not make selects the code and
 *  says so, so the player copies it by hand. */
export function codeBlock(code: string, words: EditorMessages['agent'], className = ''): HTMLElement {
  const box = element('div', `editor-agent__code ${className}`.trim());
  const text = element('pre', 'editor-agent__text');
  write(text, code);
  // Both labels share one cell, so the button keeps its width when it says it copied.
  const copy = button('on-button editor-agent__copy');
  const idle = element('span', 'editor-agent__copy-idle');
  write(idle, words.copy);
  const done = element('span', 'editor-agent__copy-done');
  write(done, words.copied);
  copy.append(idle, done);
  const failed = noteLine(words.copyFailed, 'editor-note editor-agent__copy-failed');
  failed.setAttribute('role', 'status');
  setHidden(failed, true);
  let timer: ReturnType<typeof setTimeout> | null = null;
  copy.addEventListener('click', () => {
    const shown = (): void => {
      setHidden(failed, true);
      copy.dataset.copied = 'true';
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => delete copy.dataset.copied, COPIED_MS);
    };
    const refused = (): void => {
      setHidden(failed, false);
      const range = document.createRange();
      range.selectNodeContents(text);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    };
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (clipboard === undefined) refused();
    else clipboard.writeText(code).then(shown, refused);
  });
  box.append(text, copy, failed);
  return box;
}
