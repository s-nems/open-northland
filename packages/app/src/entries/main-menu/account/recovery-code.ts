import { messages } from '@open-northland/i18n';
import { CLIPBOARD_DONE_SHOWN_MS, writeClipboard } from '@open-northland/ui/parts/clipboard';
import { node } from '../dom.js';
import type { Step } from './window.js';

/** What brought a new code: an account just made, a wish for another one, or getting the account back. */
export type CodeCause = 'signUp' | 'renewed' | 'recoveredByCode' | 'recoveredByMail';

/** Shows a recovery code, which the server says only once: nothing but the player's word leads on. */
export function recoveryCodeStep(code: string, cause: CodeCause, done: () => void): Step {
  const copy = messages().account;
  const notes: Readonly<Record<CodeCause, readonly string[]>> = {
    signUp: [],
    renewed: [copy.code.newer],
    // The server ended every other way in along with the old code.
    recoveredByCode: [copy.code.newer, copy.code.loginsAndEmailGone],
    recoveredByMail: [copy.code.newer, copy.code.loginsGone],
  };
  const shown = node('output', 'account-code', code);
  shown.setAttribute('aria-label', copy.recoveryCode);
  const copyButton = node('button', 'main-menu__ghost', copy.code.copy);
  copyButton.type = 'button';
  let timer: ReturnType<typeof setTimeout> | undefined;
  copyButton.addEventListener('click', async () => {
    if (!(await writeClipboard(code))) {
      // Out of reach of the page: the player copies the marked text.
      window.getSelection()?.selectAllChildren(shown);
      return;
    }
    copyButton.textContent = copy.code.copied;
    clearTimeout(timer);
    timer = setTimeout(() => {
      copyButton.textContent = copy.code.copy;
    }, CLIPBOARD_DONE_SHOWN_MS);
  });
  const written = node('button', 'main-menu__primary', copy.code.done);
  written.type = 'button';
  written.addEventListener('click', done);
  const line = node('div', 'account-code__line');
  line.append(shown, copyButton);
  return {
    title: copy.code.title,
    body: [
      node('p', '', copy.code.why),
      line,
      ...notes[cause].map((note) => node('p', 'account-window__muted', note)),
      written,
    ],
    focus: copyButton,
    leave: null,
    dispose: () => clearTimeout(timer),
  };
}
