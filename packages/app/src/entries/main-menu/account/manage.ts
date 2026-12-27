import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { OutsideDoor } from '@open-northland/client-shell/api/outside';
import {
  type Account,
  type AccountError,
  type AuthFeatures,
  checkAccountName,
  type OutsideLogin,
} from '@open-northland/data';
import { currentLocale, formatMessage, messages } from '@open-northland/i18n';
import { rememberFlag } from '../../../net/identity.js';
import { node, textButton } from '../dom.js';
import { ownFlag } from '../network/flags/own.js';
import { flagPicker } from '../network/flags/picker.js';
import {
  accountForm,
  emailField,
  type Field,
  type Form,
  type FormParts,
  newNameField,
  newPasswordField,
  ownNameField,
  passwordField,
} from './form.js';
import { type MailedCodeParts, showMailedCode } from './mailed-code.js';
import { SERVICE_NAMES, visitOutside } from './outside.js';
import { accountOverview } from './overview.js';
import { type Problem, problemOf } from './problems.js';
import { sentence } from './sentence.js';
import { whenReady } from './sign-in.js';
import { accountWindow, type Step } from './window.js';

/** The window of the player's own account: what it holds, and every change to it. `renamed` runs once they go by
 *  another name or flag. */
export function openAccount(anchor: HTMLElement, player: PlayerAccount, renamed: () => void): void {
  const copy = messages().account;
  const { manage } = copy;
  const win = accountWindow(anchor, true, () => undefined);

  const start = (features: AuthFeatures, door: OutsideDoor | null): void => {
    /** The overview, with what just happened above it. */
    const overview = (...news: readonly (Node | string)[]): void => {
      const account = player.current ?? null;
      if (account === null) {
        signedOut();
        return;
      }
      const notice = node('p', 'account-window__notice');
      notice.setAttribute('role', 'status');
      notice.append(...news);
      const parts = accountOverview(player, account, features, {
        rename: () => rename(account),
        changePassword: () => changePassword(account),
        connect: (service) => connect(account, service),
        disconnect: (service) => disconnect(account, service),
        setEmail: () => setEmail(account),
        confirmEmail: () =>
          confirmEmail({ email: account.nextEmail ?? '', again: null, back: () => setEmail(account) }),
        delete: () => erase(account),
        async signOut() {
          const left = await win.hold(player.signOut());
          if (left.ok) win.close();
          else notice.textContent = problemOf(left.error).text;
        },
      });
      win.show({ title: copy.title, body: [notice, ...parts], focus: notice, leave: 'close' });
    };
    const back = (): void => overview();

    /** The session ended meanwhile: its owner ended it elsewhere, or it grew old. */
    const signedOut = (): void => {
      const again = textButton('main-menu__primary', copy.signIn, win.close);
      win.show({ title: copy.title, body: [node('p', '', copy.errors.signedOut), again], leave: 'close' });
    };

    interface Change extends Omit<FormParts, 'send'> {
      readonly title: string;
      readonly hint?: string;
      readonly run: () => Promise<ApiResult<unknown, AccountError>>;
      readonly done: () => void;
      /** The service the change is about, for the words of a refusal. */
      readonly service?: OutsideLogin;
    }

    /** A step with one form that changes the account; `show` comes back to it. Without a password the server
     *  may first want a new sign-in through the other service, after which the form is sent again. */
    const change = ({
      title,
      hint,
      run,
      done,
      service,
      ...parts
    }: Change): Form & { readonly show: () => void } => {
      const form = accountForm(win, {
        ...parts,
        async send() {
          const changed = await run();
          if (changed.ok) {
            done();
            return null;
          }
          if (changed.error.error === 'signInAgain') {
            confirmAgain(step, () => form.submit());
            return null;
          }
          if (changed.error.error === 'signedOut') {
            signedOut();
            return null;
          }
          return problemOf(changed.error, service === undefined ? '' : SERVICE_NAMES[service]);
        },
      });
      if (parts.fields.some(({ input }) => input.type === 'password')) form.element.prepend(owner());
      const step: Step = {
        title,
        body: [...(hint === undefined ? [] : [node('p', '', hint)]), form.element],
        leave: back,
      };
      const show = (): void => win.show(step);
      show();
      return { ...form, show };
    };

    /** Tells a password manager whose password a form asks for or changes. */
    const owner = (): HTMLInputElement => {
      const name = node('input', 'account-form__owner');
      name.type = 'text';
      name.autocomplete = 'username';
      name.readOnly = true;
      name.tabIndex = -1;
      name.value = player.current?.name ?? '';
      return name;
    };

    /** Asks for the password again, of an account that has one. */
    const confirmation = (account: Account): readonly Field[] =>
      account.logins.includes('password') ? [passwordField('current')] : [];
    const typed = ([field]: readonly Field[]) => (field === undefined ? {} : { password: field.input.value });

    const confirmAgain = (step: Step, again: () => void, problem: Problem | null = null): void => {
      const before = player.current;
      const service = before?.logins.find((login) => login !== 'password');
      if (service === undefined || door === null || !before) {
        back();
        return;
      }
      const named = { service: SERVICE_NAMES[service] };
      const go = textButton('main-menu__primary', formatMessage(copy.continueWith, named), () =>
        visitOutside({
          win,
          account: player,
          door,
          service,
          returned(what, visit) {
            if (what.state === 'needsName') {
              visit.cancel();
              back();
            } else if (what.account.id === before.id) {
              win.show(step);
              again();
            } else overview(...sentence(manage.otherAccount, { name: node('bdi', '', what.account.name) }));
          },
          failed: (refusal) => confirmAgain(step, again, refusal && problemOf(refusal, named.service)),
        }),
      );
      const alert = node('p', 'account-form__alert', problem?.text);
      alert.setAttribute('role', 'alert');
      const text = node('p', '', formatMessage(manage.confirmAgain, named));
      win.show({ title: step.title, body: [text, alert, go], focus: go, leave: () => win.show(step) });
    };

    const rename = (account: Account): void => {
      const name = newNameField(account.name);
      const flag = flagPicker();
      const flagLine = node('div', 'account-field');
      flagLine.append(node('span', 'account-field__label', messages().network.flag), flag.element);
      const isSameName = (): boolean => name.input.value.trim() === account.name;
      change({
        title: manage.changeName,
        hint: manage.nameRule,
        fields: [name],
        notes: [flagLine],
        submit: copy.save,
        // A name that stays costs none of the changes a player has.
        run: async () => (isSameName() ? { ok: true, value: undefined } : player.rename(name.input.value)),
        done() {
          const isOther = !isSameName() || flag.value() !== ownFlag();
          rememberFlag(flag.value());
          if (isOther) renamed();
          if (isSameName()) overview();
          else overview(...sentence(manage.renamed, { name: node('bdi', '', player.current?.name) }));
        },
      });
      name.input.select();
    };

    const changePassword = (account: Account): void => {
      if (account.email === null) {
        setEmail(account, manage.passwordEmail, () => changePassword(player.current ?? account));
        return;
      }
      const current = confirmation(account);
      const password = newPasswordField();
      change({
        title: current.length > 0 ? manage.changePassword : manage.setPassword,
        fields: [...current, password],
        submit: copy.save,
        run: () =>
          player.changePassword({
            password: password.input.value,
            ...(current[0] === undefined ? {} : { current: current[0].input.value }),
          }),
        done: () => overview(manage.passwordChanged),
      });
    };

    const connect = (account: Account, service: OutsideLogin): void => {
      if (door === null) return;
      const named = { service: SERVICE_NAMES[service] };
      const current = confirmation(account);
      const visit = (): void =>
        visitOutside({
          win,
          account: player,
          door,
          service,
          linking: typed(current),
          returned: () => overview(formatMessage(manage.serviceAdded, named)),
          failed(refusal) {
            if (refusal?.error === 'signInAgain') {
              // The browser opens a window only at a click, so the step waits for one.
              confirmAgain(step, () => undefined);
              return;
            }
            win.show(step);
            form.tell(refusal && problemOf(refusal, named.service));
          },
        });
      const form = accountForm(win, {
        fields: current,
        submit: formatMessage(copy.continueWith, named),
        async send() {
          visit();
          return null;
        },
      });
      const step: Step = {
        title: formatMessage(manage.connectTitle, named),
        body: [form.element],
        leave: back,
      };
      if (current.length === 0) visit();
      else win.show(step);
    };

    const disconnect = (account: Account, service: OutsideLogin): void => {
      const named = { service: SERVICE_NAMES[service] };
      const current = confirmation(account);
      change({
        title: formatMessage(manage.disconnectTitle, named),
        hint: formatMessage(manage.disconnectHint, named),
        fields: current,
        submit: manage.disconnect,
        service,
        run: () => player.removeLogin(service, typed(current)),
        done: () => overview(formatMessage(manage.serviceRemoved, named)),
      });
    };

    /** Asks for an address and its code; `then` is where the confirmed one leads. */
    const setEmail = (account: Account, hint = manage.emailWhy, then?: () => void): void => {
      const email = emailField(hint);
      const current = confirmation(account);
      const run = () =>
        player.setEmail({ email: email.input.value, language: currentLocale(), ...typed(current) });
      const { show } = change({
        title: account.email === null ? manage.addEmail : manage.changeEmail,
        fields: [email, ...current],
        submit: copy.lost.send,
        run,
        done: () =>
          confirmEmail({
            email: email.input.value.trim(),
            async again() {
              const sent = await run();
              if (sent.ok) return null;
              if (sent.error.error !== 'signInAgain') return problemOf(sent.error);
              show();
              return null;
            },
            back: show,
            then,
          }),
      });
    };

    interface AwaitedEmail extends Pick<MailedCodeParts, 'email' | 'again' | 'back'> {
      readonly then?: (() => void) | undefined;
    }

    const confirmEmail = ({ then = () => overview(manage.emailAdded), ...awaited }: AwaitedEmail): void => {
      // Their own address typed again needs no code.
      if ((player.current?.nextEmail ?? null) === null) {
        then();
        return;
      }
      showMailedCode(win, {
        ...awaited,
        title: copy.code.title,
        sent: copy.code.sent,
        submit: copy.code.confirm,
        async send(code) {
          const confirmed = await player.confirmEmail(code);
          if (confirmed.ok) then();
          else if (confirmed.error.error === 'signedOut') signedOut();
          else return problemOf(confirmed.error);
          return null;
        },
      });
    };

    const erase = (account: Account): void => {
      const caption = node('p', 'account-window__confirm');
      const own = node('bdi', 'account-window__own-name', account.name);
      caption.append(...sentence(copy.delete.typeName, { name: own }));
      const current = confirmation(account);
      const name = ownNameField((typed) => {
        const checked = checkAccountName(typed);
        const theirs = checked.ok && checked.name === account.name;
        return theirs ? null : { at: 'name', text: copy.delete.notYourName };
      });
      change({
        title: copy.delete.title,
        fields: [name, ...current],
        submit: copy.delete.now,
        danger: true,
        run: () => player.delete(typed(current)),
        done: erased,
      }).element.prepend(
        ...[copy.delete.goes, copy.delete.recordings, copy.delete.stays].map((text) => node('p', '', text)),
        caption,
      );
    };

    const erased = (): void => {
      const gone = node('p', '', copy.delete.done);
      gone.setAttribute('role', 'status');
      const close = textButton('main-menu__primary', copy.close, win.close);
      win.show({ title: copy.delete.doneTitle, body: [gone, close], leave: 'close' });
    };

    overview();
  };

  whenReady(
    win,
    copy.title,
    async () => {
      const [who, features, door] = await Promise.all([
        player.refresh(),
        player.features(),
        player.outsideDoor(),
      ]);
      if (!who.ok) return { ok: false, problem: problemOf(who.error) };
      if (!features.ok) return { ok: false, problem: problemOf(features.error) };
      return { ok: true, value: { features: features.value, door } };
    },
    ({ features, door }) => start(features, door),
  );
}
