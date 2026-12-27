import type { MailedCode, PlayerAccount } from '@open-northland/client-shell/api/account';
import type { OutsideDoor, OutsideSignIn } from '@open-northland/client-shell/api/outside';
import type { Account, AuthFeatures, OutsideLogin } from '@open-northland/data';
import { currentLocale, messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import {
  accountForm,
  emailField,
  linkButton,
  loginField,
  newNameField,
  newPasswordField,
  passwordField,
} from './form.js';
import { showMailedCode } from './mailed-code.js';
import { offeredServices, SERVICE_NAMES, visitOutside, waysOutside } from './outside.js';
import { type Problem, problemOf } from './problems.js';
import { acceptedTerms } from './terms.js';
import { type AccountWindow, accountWindow } from './window.js';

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

/** What stands over the first step. */
export interface SignInHead {
  readonly title: string;
  readonly why: string;
}

/** The window that signs a player in. Settles with the account, or null when the player closed it without one. */
export function openSignIn(anchor: HTMLElement, account: PlayerAccount): Promise<Account | null> {
  const { signIn: title, why } = messages().account;
  return new Promise((resolve) => {
    const win = accountWindow(anchor, false, () => resolve(account.current ?? null));
    signInSteps(win, account, { title, why });
  });
}

/**
 * Signs a player in within `win`: through another service, by name or address and password, with a new account
 * or by a new password for one. Closes it once somebody is signed in, and on a server without accounts.
 */
export function signInSteps(win: AccountWindow, account: PlayerAccount, { title, why }: SignInHead): void {
  const copy = messages().account;

  const start = ({ features, door }: Offer): void => {
    const services = door === null ? [] : offeredServices(features);
    const mailed = account.mailedCode;
    // The fields stay as the player left them while the window shows other steps.
    const login = loginField(account.name ?? '');
    const name = newNameField(mailed?.for === 'signUp' ? mailed.name : '');
    const email = emailField(copy.emailHint, mailed?.email);
    const password = newPasswordField(copy.password);
    /** Back to the step of the code that is still on its way, from the form that asks for another. */
    const toCode = (of: MailedCode['for'], step: () => void): readonly Node[] =>
      account.mailedCode?.for === of ? [linkButton(copy.code.have, step)] : [];
    const typed = (): { readonly name: string; readonly address: string } => {
      const text = login.input.value.trim();
      return text.includes('@') ? { name: '', address: text } : { name: text, address: '' };
    };

    const signIn = (problem: Problem | null = null): void => {
      const own = passwordField('password');
      const form = accountForm(win, {
        fields: [login, own],
        submit: copy.signIn,
        async send() {
          const signedIn = await account.signIn({ login: login.input.value, password: own.input.value });
          if (!signedIn.ok) return problemOf(signedIn.error);
          win.close();
          return null;
        },
      });
      const more: Node[] = [];
      if (features.email) {
        const links = node('div', 'account-window__links');
        links.append(linkButton(copy.create, signUp), linkButton(copy.forgotten, lost));
        more.push(links);
      } else if (services.length === 0) more.push(node('p', 'account-window__muted', copy.noSignUp));
      win.show({
        title,
        body: [
          node('p', 'account-window__why', why),
          ...waysOutside(services, goOutside),
          form.element,
          ...more,
        ],
        focus: login.input.value === '' ? login.input : own.input,
        leave: 'close',
      });
      if (problem !== null) form.tell(problem);
    };

    const signUp = (problem: Problem | null = null): void => {
      const links = node('div', 'account-window__links');
      links.append(
        linkButton(copy.haveAccount, () => signIn()),
        ...toCode('signUp', confirmAccount),
      );
      if (name.input.value === '' && typed().name !== account.name) name.input.value = typed().name;
      if (email.input.value === '') email.input.value = typed().address;
      const form = accountForm(win, {
        fields: [name, email, password],
        notes: [acceptedTerms()],
        submit: copy.createNow,
        below: [links],
        async send() {
          const refused = await askForAccount(name.input.value, email.input.value.trim());
          if (refused === null) confirmAccount();
          return refused;
        },
      });
      win.show({
        title: copy.create,
        body: [form.element],
        focus: name.input,
        leave: () => signIn(),
      });
      if (problem !== null) form.tell(problem);
    };

    const askForAccount = async (wanted: string, address: string): Promise<Problem | null> => {
      const asked = await account.register({
        name: wanted,
        email: address,
        password: password.input.value,
        terms,
        language: currentLocale(),
      });
      return asked.ok ? null : refusedNewAccount(asked.error);
    };

    /** Whether the code made the account before, and only the answer was lost: then it lets its player in. */
    const madeBefore = async (login: string): Promise<boolean> =>
      password.input.value !== '' && (await account.signIn({ login, password: password.input.value })).ok;

    const confirmAccount = (): void => {
      const sent = account.mailedCode;
      if (sent?.for !== 'signUp') {
        signUp();
        return;
      }
      showMailedCode(win, {
        title: copy.code.title,
        sent: copy.code.sent,
        email: sent.email,
        submit: copy.code.confirm,
        async send(code) {
          const made = await account.confirmSignUp(code);
          if (made.ok || (made.error.error === 'codeEnded' && (await madeBefore(sent.name)))) {
            win.close();
            return null;
          }
          const problem = problemOf(made.error);
          // Somebody took the name or the address while the code was on its way.
          if (problem.at !== 'name' && problem.at !== 'email') return problem;
          signUp(problem);
          return null;
        },
        // The page keeps no password for a window opened anew.
        again: password.input.value === '' ? null : () => askForAccount(sent.name, sent.email),
        back: signUp,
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

    const firstName = (outside: OutsideSignIn, suggested = name.input.value): void => {
      const chosen = newNameField(suggested);
      const form = accountForm(win, {
        fields: [chosen],
        notes: [acceptedTerms()],
        submit: copy.createNow,
        async send() {
          const made = await outside.complete(chosen.input.value, terms);
          if (made.ok) win.close();
          else if (made.error.error === 'attemptEnded') signIn(problemOf(made.error));
          else return refusedNewAccount(made.error);
          return null;
        },
      });
      win.show({
        title: copy.outside.chooseName,
        body: [form.element],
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

    const lostEmail = emailField(copy.lost.mailHint, mailed?.email);
    const askForReset = async (address: string): Promise<Problem | null> => {
      const sent = await account.sendReset({ email: address, language: currentLocale() });
      return sent.ok ? null : problemOf(sent.error);
    };
    const lost = (): void => {
      if (lostEmail.input.value === '') lostEmail.input.value = typed().address || email.input.value;
      const form = accountForm(win, {
        fields: [lostEmail],
        submit: copy.lost.send,
        below: toCode('reset', setNewPassword),
        async send() {
          const refused = await askForReset(lostEmail.input.value.trim());
          if (refused === null) setNewPassword();
          return refused;
        },
      });
      win.show({
        title: copy.lost.title,
        body: [form.element],
        focus: lostEmail.input,
        leave: () => signIn(),
      });
    };

    const setNewPassword = (): void => {
      const sent = account.mailedCode;
      if (sent?.for !== 'reset') {
        lost();
        return;
      }
      const next = newPasswordField();
      showMailedCode(win, {
        title: copy.lost.title,
        sent: copy.code.sent,
        email: sent.email,
        fields: [next],
        notes: [node('p', 'account-window__muted', copy.lost.others)],
        submit: copy.lost.set,
        async send(code) {
          const back = await account.confirmReset({ code, password: next.input.value });
          if (!back.ok) return problemOf(back.error);
          win.close();
          return null;
        },
        again: () => askForReset(sent.email),
        back: lost,
      });
    };

    // A code is on its way since the window was closed.
    if (mailed?.for === 'signUp') confirmAccount();
    else if (mailed?.for === 'reset') setNewPassword();
    else signIn();
  };

  whenReady(
    win,
    title,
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
      if (signedIn || !offer.features.accounts) win.close();
      else start(offer);
    },
  );
}
