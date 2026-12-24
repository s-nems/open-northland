import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { OutsideDoor, OutsideSignIn } from '@open-northland/client-shell/api/outside';
import type { Account, AuthFeatures, OutsideLogin } from '@open-northland/data';
import { currentLocale, messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import {
  accountForm,
  emailField,
  type Field,
  mailedCodeField,
  newNameField,
  newPasswordField,
  ownNameField,
  passwordField,
  recoveryCodeField,
} from './form.js';
import { offeredServices, SERVICE_NAMES, serviceButtons, visitOutside } from './outside.js';
import { type Problem, problemOf } from './problems.js';
import { type CodeCause, recoveryCodeStep } from './recovery-code.js';
import { newAccountNotes } from './terms.js';
import { type AccountWindow, accountWindow } from './window.js';

export function linkButton(text: string, action: () => void): HTMLButtonElement {
  const button = node('button', 'account-link', text);
  button.type = 'button';
  button.addEventListener('click', action);
  return button;
}

/** Waits for what a window needs to know from the server; a failed start can be tried again there. */
export function whenReady<T>(
  win: AccountWindow,
  title: string,
  ask: () => Promise<
    { readonly ok: true; readonly value: T } | { readonly ok: false; readonly problem: Problem }
  >,
  ready: (value: T) => void,
): void {
  const copy = messages().account;
  let left = false;
  const start = async (): Promise<void> => {
    const waiting = node('p', 'account-window__waiting', copy.connecting);
    waiting.setAttribute('role', 'status');
    win.show({
      title,
      body: [waiting],
      leave: 'close',
      dispose() {
        left = true;
      },
    });
    left = false;
    const asked = await ask();
    if (left) return;
    if (asked.ok) {
      ready(asked.value);
      return;
    }
    const { text, ownServerPage } = asked.problem;
    const alert = node('p', 'account-form__alert', text);
    alert.setAttribute('role', 'alert');
    if (ownServerPage !== undefined) {
      const link = node('a', 'main-menu__primary', copy.ownServer);
      link.href = ownServerPage;
      win.show({ title, body: [alert, link], focus: link, leave: 'close' });
      return;
    }
    const retry = node('button', 'main-menu__primary', copy.retry);
    retry.type = 'button';
    retry.addEventListener('click', () => void start());
    win.show({ title, body: [alert, retry], leave: 'close' });
  };
  void start();
}

interface Offer {
  readonly features: AuthFeatures;
  readonly door: OutsideDoor | null;
}

/**
 * The window that signs a player in: by name and password, through another service, with a new account or by
 * getting a lost one back. Settles with the account, or null when the player closed it without one.
 */
export function openSignIn(anchor: HTMLElement, account: PlayerAccount): Promise<Account | null> {
  return new Promise((resolve) => {
    const copy = messages().account;
    const win = accountWindow(anchor, false, () => resolve(account.current ?? null));
    /** What the player typed in one step and need not type again in the next. */
    let typedName = account.name ?? '';
    const remembered = (name: Field): Field => {
      name.input.addEventListener('input', () => {
        typedName = name.input.value;
      });
      return name;
    };

    const start = ({ features, door }: Offer): void => {
      const services = door === null ? [] : offeredServices(features);

      const signIn = (problem: Problem | null = null): void => {
        const name = remembered(ownNameField(typedName));
        const password = passwordField('password');
        const form = accountForm(win, {
          fields: [name, password],
          submit: copy.signIn,
          async send() {
            const signedIn = await account.signIn({ name: name.input.value, password: password.input.value });
            if (!signedIn.ok) return problemOf(signedIn.error);
            win.close();
            return null;
          },
        });
        const links = node('div', 'account-window__links');
        links.append(linkButton(copy.create, signUp), linkButton(copy.forgotten, lostByCode));
        win.show({
          title: copy.signIn,
          body: [
            node('p', '', copy.why),
            ...serviceButtons(services, (service) => goOutside(service)),
            ...(services.length === 0 ? [] : [node('p', 'account-window__or', copy.orPassword)]),
            form.element,
            links,
          ],
          focus: typedName === '' ? name.input : password.input,
          leave: 'close',
        });
        if (problem !== null) form.tell(problem);
      };

      const signUp = (): void => {
        const name = remembered(newNameField(typedName));
        const password = newPasswordField(copy.password);
        const form = accountForm(win, {
          fields: [name, password],
          notes: newAccountNotes(),
          submit: copy.createNow,
          async send() {
            const typed = { name: name.input.value, password: password.input.value };
            const made = await account.register({ ...typed, terms });
            if (!made.ok) return refusedNewAccount(made.error);
            showCode(made.value.recoveryCode, 'signUp');
            return null;
          },
        });
        win.show({
          title: copy.create,
          body: [form.element, linkButton(copy.haveAccount, () => signIn())],
          leave: () => signIn(),
        });
      };

      const goOutside = (service: OutsideLogin): void => {
        if (door === null) return;
        visitOutside({
          win,
          account,
          door,
          service,
          returned(what, outside) {
            if (what.state === 'needsName') firstName(outside, what.suggestedName);
            else win.close();
          },
          failed: (refusal) => signIn(refusal && problemOf(refusal, SERVICE_NAMES[service])),
        });
      };

      const firstName = (outside: OutsideSignIn, suggested = typedName): void => {
        const name = newNameField(suggested);
        const form = accountForm(win, {
          fields: [name],
          notes: newAccountNotes(),
          submit: copy.createNow,
          async send() {
            const made = await outside.complete(name.input.value, terms);
            if (made.ok) {
              showCode(made.value.recoveryCode, 'signUp');
              return null;
            }
            if (made.error.error !== 'attemptEnded') return refusedNewAccount(made.error);
            signIn(problemOf(made.error));
            return null;
          },
        });
        win.show({
          title: copy.outside.chooseName,
          body: [node('p', '', copy.outside.firstTime), form.element],
          leave: () => signIn(),
        });
      };

      /** The version of the terms in force. */
      let { terms } = features;
      const refusedNewAccount = async (error: Parameters<typeof problemOf>[0]): Promise<Problem> => {
        if (error.error === 'termsRequired') {
          const now = await account.features(true);
          if (now.ok) terms = now.value.terms;
        }
        return problemOf(error);
      };

      const showCode = (code: string, cause: CodeCause): void =>
        win.show(recoveryCodeStep(code, cause, win.close));

      const lostTabs = (byMail: boolean): readonly Node[] => {
        if (!features.email) return [];
        const tabs = node('div', 'main-menu__seg account-window__tabs');
        for (const [label, open, on] of [
          [copy.lost.byCode, lostByCode, !byMail],
          [copy.lost.byMail, lostByMail, byMail],
        ] as const) {
          const tab = node('button', on ? 'main-menu__seg-btn is-active' : 'main-menu__seg-btn', label);
          tab.type = 'button';
          tab.setAttribute('aria-pressed', String(on));
          tab.addEventListener('click', () => open());
          tabs.append(tab);
        }
        return [tabs];
      };
      const lost = (byMail: boolean, form: HTMLElement, focus: HTMLElement): void =>
        win.show({
          title: copy.lost.title,
          body: [...lostTabs(byMail), form, node('p', 'account-window__muted', copy.lost.neither)],
          focus,
          leave: () => signIn(),
        });

      const lostByCode = (): void => {
        const name = remembered(ownNameField(typedName));
        const code = recoveryCodeField();
        const password = newPasswordField();
        const form = accountForm(win, {
          fields: [name, code, password],
          submit: copy.lost.set,
          async send() {
            const typed = {
              name: name.input.value,
              code: code.input.value,
              password: password.input.value,
            };
            const back = await account.recover(typed);
            if (!back.ok) return problemOf(back.error);
            showCode(back.value.recoveryCode, 'recoveredByCode');
            return null;
          },
        });
        lost(false, form.element, typedName === '' ? name.input : code.input);
      };

      let typedEmail = '';
      const lostByMail = (problem: Problem | null = null): void => {
        const email = emailField(copy.lost.mailHint, typedEmail);
        const form = accountForm(win, {
          fields: [email],
          submit: copy.lost.send,
          async send() {
            typedEmail = email.input.value;
            const sent = await account.sendReset({ email: typedEmail, language: currentLocale() });
            if (!sent.ok) return problemOf(sent.error);
            enterMailedCode(sent.value.reset);
            return null;
          },
        });
        lost(true, form.element, email.input);
        if (problem !== null) form.tell(problem);
      };

      const enterMailedCode = (reset: string): void => {
        const code = mailedCodeField();
        const password = newPasswordField();
        const form = accountForm(win, {
          fields: [code, password],
          submit: copy.lost.set,
          async send() {
            const typed = { reset, code: code.input.value, password: password.input.value };
            const back = await account.confirmReset(typed);
            if (back.ok) showCode(back.value.recoveryCode, 'recoveredByMail');
            else if (back.error.error === 'codeEnded') lostByMail(problemOf(back.error));
            else return problemOf(back.error);
            return null;
          },
        });
        win.show({
          title: copy.lost.title,
          body: [node('p', '', copy.lost.sent), form.element],
          leave: () => lostByMail(),
        });
      };

      signIn();
    };

    whenReady(
      win,
      copy.signIn,
      async () => {
        const [who, features, door] = await Promise.all([
          account.signedIn(),
          account.features(),
          account.outsideDoor(),
        ]);
        if (!who.ok) return { ok: false, problem: problemOf(who.error) };
        if (!features.ok) return { ok: false, problem: problemOf(features.error) };
        return { ok: true, value: { signedIn: who.value !== null, features: features.value, door } };
      },
      ({ signedIn, ...offer }) => {
        // Signed in before, in another tab or before this machine forgot the name.
        if (signedIn) win.close();
        else start(offer);
      },
    );
  });
}
