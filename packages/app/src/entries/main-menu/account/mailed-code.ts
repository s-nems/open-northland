import { MAILED_CODE_MINUTES } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { accountForm, type Field, linkButton, mailedCodeField } from './form.js';
import type { Problem } from './problems.js';
import { sentence } from './sentence.js';
import type { AccountWindow } from './window.js';

export interface MailedCodeParts {
  readonly title: string;
  /** Says where the code went, with the places `{email}` and `{minutes}`. */
  readonly sent: string;
  readonly email: string;
  /** Asked for along with the code. */
  readonly fields?: readonly Field[];
  readonly notes?: readonly Node[];
  readonly submit: string;
  /** Brings the code back; what to tell the player, or null when it went through. */
  readonly send: (code: string) => Promise<Problem | null>;
  /** Has another code sent. Null where that takes something only the step before asks for: the player is led
   *  there. */
  readonly again: (() => Promise<Problem | null>) | null;
  /** The step before, where the address can be corrected. */
  readonly back: () => void;
}

/** The step that waits for a mailed code. */
export function showMailedCode(win: AccountWindow, parts: MailedCodeParts): void {
  const { title, sent, email, fields = [], notes = [], submit, send, again, back } = parts;
  const copy = messages().account.code;
  const code = mailedCodeField();
  const form = accountForm(win, {
    fields: [code, ...fields],
    notes,
    submit,
    send: () => send(code.input.value),
  });
  const notice = node('p', 'account-window__notice');
  notice.setAttribute('role', 'status');
  const sendAgain = async (): Promise<void> => {
    if (again === null) {
      back();
      return;
    }
    notice.textContent = '';
    another.disabled = true;
    const problem = await win.hold(again());
    another.disabled = false;
    form.tell(problem);
    if (problem !== null) return;
    notice.textContent = copy.sentAgain;
    code.input.value = '';
    code.input.focus();
  };
  const where = node('p');
  const told = formatMessage(sent, { minutes: MAILED_CODE_MINUTES });
  where.append(...sentence(told, { email: node('bdi', 'account-window__address', email) }));
  const another = linkButton(copy.again, () => void sendAgain());
  const links = node('div', 'account-window__links');
  links.append(another, linkButton(copy.otherEmail, back));
  win.show({ title, body: [where, notice, form.element, links], focus: code.input, leave: back });
}
