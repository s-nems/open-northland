import {
  checkAccountName,
  emailAddress,
  MAILED_CODE_DIGITS,
  MAX_EMAIL_ADDRESS,
  MAX_RAW_ACCOUNT_NAME,
  PASSWORD_LENGTH,
} from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { type FieldId, nameProblem, type Problem, passwordProblem } from './problems.js';
import type { AccountWindow } from './window.js';

export interface Field {
  readonly id: FieldId;
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
  /** What is wrong with it as typed, before the server is asked. */
  readonly check: () => Problem | null;
  /** Shows a problem in place of the hint; null takes it back. */
  mark(text: string | null): void;
}

interface FieldParts {
  readonly id: FieldId;
  readonly label: string;
  readonly hint?: string;
  readonly autocomplete: AutoFill;
  readonly check?: (typed: string) => Problem | null;
}

let fieldCount = 0;

function field({ id, label, hint = '', autocomplete, check = () => null }: FieldParts): Field {
  const element = node('div', 'account-field');
  const input = node('input', 'account-field__input');
  input.type = 'text';
  input.id = `account-field-${++fieldCount}`;
  input.name = autocomplete || id;
  input.autocomplete = autocomplete;
  input.spellcheck = false;
  input.autocapitalize = 'off';
  const caption = node('label', 'account-field__label', label);
  caption.htmlFor = input.id;
  const note = node('p', 'account-field__note', hint);
  note.id = `${input.id}-note`;
  input.setAttribute('aria-describedby', note.id);
  const mark = (text: string | null): void => {
    note.textContent = text ?? hint;
    note.classList.toggle('is-problem', text !== null);
    input.setAttribute('aria-invalid', String(text !== null));
  };
  const line = node('div', 'account-field__line');
  line.append(input);
  element.append(caption, line, note);
  const checked = () => check(input.value);
  input.addEventListener('input', () => mark(null));
  // Once the player is done with it; an empty field says nothing until the form is sent.
  input.addEventListener('change', () => mark(input.value === '' ? null : (checked()?.text ?? null)));
  return { id, element, input, check: checked, mark };
}

/** What a player signs in with: the name of their account or its address. */
export function loginField(value: string): Field {
  const login = field({ id: 'login', label: messages().account.login, autocomplete: 'username' });
  login.input.value = value;
  login.input.maxLength = MAX_EMAIL_ADDRESS;
  return login;
}

/** The name of the player's own account, typed to confirm something. */
export function ownNameField(check: (typed: string) => Problem | null): Field {
  const own = field({ id: 'name', label: messages().account.name, autocomplete: 'off', check });
  own.input.maxLength = MAX_RAW_ACCOUNT_NAME;
  return own;
}

/** A name to take. */
export function newNameField(value = ''): Field {
  const copy = messages().account;
  const taken = field({
    id: 'name',
    label: copy.name,
    hint: copy.nameHint,
    autocomplete: 'username',
    check(typed) {
      const checked = checkAccountName(typed);
      return checked.ok ? null : nameProblem(checked.problem);
    },
  });
  taken.input.value = value;
  taken.input.maxLength = MAX_RAW_ACCOUNT_NAME;
  return taken;
}

function withShowButton(password: Field): Field {
  const copy = messages().account;
  const { input } = password;
  input.type = 'password';
  const show = node('button', 'account-field__show', copy.showPassword);
  show.type = 'button';
  show.setAttribute('aria-controls', input.id);
  show.setAttribute('aria-pressed', 'false');
  show.addEventListener('click', () => {
    const shown = input.type === 'password';
    input.type = shown ? 'text' : 'password';
    show.textContent = shown ? copy.hidePassword : copy.showPassword;
    show.setAttribute('aria-pressed', String(shown));
    input.focus();
  });
  input.after(show);
  return password;
}

/** The password until now: of a sign-in, or asked again before a change that matters. */
export function passwordField(id: 'password' | 'current'): Field {
  const copy = messages().account;
  const label = id === 'current' ? copy.currentPassword : copy.password;
  return withShowButton(field({ id, label, autocomplete: 'current-password' }));
}

export function newPasswordField(label = messages().account.newPassword): Field {
  const hint = formatMessage(messages().account.passwordHint, { min: PASSWORD_LENGTH.min });
  return withShowButton(
    field({
      id: 'password',
      label,
      hint,
      autocomplete: 'new-password',
      check(typed) {
        const { length } = [...typed];
        if (length < PASSWORD_LENGTH.min) return passwordProblem('short');
        return length > PASSWORD_LENGTH.max ? passwordProblem('long') : null;
      },
    }),
  );
}

export function mailedCodeField(): Field {
  const copy = messages().account;
  const code = field({
    id: 'code',
    label: copy.mailedCode,
    autocomplete: 'one-time-code',
    // The server counts the tries, so a digit left out must not cost one.
    check: (typed) =>
      typed.replace(/\D/g, '').length === MAILED_CODE_DIGITS
        ? null
        : { at: 'code', text: copy.errors.wrongCode },
  });
  code.input.inputMode = 'numeric';
  code.input.classList.add('is-code');
  return code;
}

export function emailField(hint: string, value = ''): Field {
  const copy = messages().account;
  const email = field({
    id: 'email',
    label: copy.email,
    hint,
    autocomplete: 'email',
    check: (typed) => (emailAddress(typed) === null ? { at: 'email', text: copy.errors.emailInvalid } : null),
  });
  // `type="email"` would bring the browser's own complaints in its own words.
  email.input.inputMode = 'email';
  email.input.value = value;
  return email;
}

/** A way to another step. */
export function linkButton(text: string, action: () => void): HTMLButtonElement {
  const button = node('button', 'account-link', text);
  button.type = 'button';
  button.addEventListener('click', () => action());
  return button;
}

export interface FormParts {
  /** Over the fields. */
  readonly above?: readonly Node[];
  readonly fields: readonly Field[];
  /** Between the fields and the button. */
  readonly notes?: readonly Node[];
  readonly submit: string;
  /** Under the button. */
  readonly below?: readonly Node[];
  readonly danger?: true;
  /** Asks the server; what to tell the player, or null when it went through. */
  readonly send: () => Promise<Problem | null>;
}

export interface Form {
  readonly element: HTMLFormElement;
  /** Shows a problem where it belongs and puts the keyboard there; null takes the last one back. */
  tell(problem: Problem | null): void;
  /** As if the player pressed the button. */
  submit(): void;
}

/** The fields and the one button of a step. While the server answers, the window holds still. */
export function accountForm(
  win: AccountWindow,
  { above = [], fields, notes = [], submit, below = [], danger, send }: FormParts,
): Form {
  const element = node('form', 'account-form');
  // The browser's bubbles speak its language, not the game's.
  element.noValidate = true;
  const alert = node('p', 'account-form__alert');
  alert.setAttribute('role', 'alert');
  const button = node('button', danger ? 'main-menu__ghost is-danger' : 'main-menu__primary', submit);
  button.type = 'submit';
  // Two parts, which stand side by side in a step with columns.
  const asked = node('div', 'account-form__part');
  asked.append(...above, ...fields.map((one) => one.element));
  const rest = node('div', 'account-form__part');
  rest.append(...notes, alert, button, ...below);
  element.append(asked, rest);

  const tell = (problem: Problem | null): void => {
    const at = fields.find(({ id }) => id === problem?.at);
    for (const one of fields) one.mark(one === at ? (problem?.text ?? null) : null);
    alert.textContent = at === undefined ? (problem?.text ?? '') : '';
    if (problem === null) return;
    // For the form as a whole the last field is the likeliest to retype: the password or the code.
    const mend = at ?? fields.at(-1);
    mend?.input.focus();
    if (mend?.input.type === 'password') mend.input.select();
  };
  let sending = false;
  const run = async (): Promise<void> => {
    if (sending) return;
    const wrong = fields.filter((one) => {
      const problem = one.check();
      one.mark(problem?.text ?? null);
      return problem !== null || one.input.value.trim() === '';
    });
    if (wrong[0] !== undefined) {
      alert.textContent = '';
      wrong[0].input.focus();
      return;
    }
    sending = true;
    button.disabled = true;
    try {
      tell(await win.hold(send()));
    } finally {
      sending = false;
      button.disabled = false;
    }
  };
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    void run();
  });
  return { element, tell, submit: () => element.requestSubmit() };
}
