import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { ApiRefusal } from '@open-northland/client-shell/api/client';
import type { OutsideDoor, OutsideReturn, OutsideSignIn } from '@open-northland/client-shell/api/outside';
import type { AccountError, AuthFeatures, OutsideLogin } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import type { AccountWindow } from './window.js';

/** What the services call themselves, in every language. */
export const SERVICE_NAMES: Readonly<Record<OutsideLogin, string>> = { google: 'Google', discord: 'Discord' };

/** The services a player can sign in through here. */
export function offeredServices(features: AuthFeatures): readonly OutsideLogin[] {
  return (['google', 'discord'] as const).filter((service) => features[service]);
}

export interface OutsideVisit {
  readonly win: AccountWindow;
  readonly account: PlayerAccount;
  readonly door: OutsideDoor;
  readonly service: OutsideLogin;
  /** Adds the login to the account signed in, confirmed with its password when it has one. */
  readonly linking?: { readonly password?: string };
  /** The player came back. */
  readonly returned: (what: OutsideReturn, signIn: OutsideSignIn) => void;
  /** The way back to the step before, with what went wrong, or null after the player's own cancel. */
  readonly failed: (refusal: ApiRefusal<AccountError> | null) => void;
}

/** Sends the player to another service and waits. Call it straight from their click. */
export function visitOutside({ win, account, door, service, linking, returned, failed }: OutsideVisit): void {
  const copy = messages().account.outside;
  const name = SERVICE_NAMES[service];
  const named = (text: string): string => formatMessage(text, { service: name });
  const status = node('p', '', named(window.desktop?.account === undefined ? copy.inWindow : copy.inBrowser));
  status.setAttribute('role', 'status');
  const signIn = account.signInOutside(door, service, {
    ...(linking === undefined ? {} : { linking }),
    blocked(url) {
      const link = node('a', 'main-menu__primary', named(copy.open));
      link.href = url;
      link.target = '_blank';
      status.textContent = copy.blocked;
      status.after(link);
      link.focus();
    },
  });
  let over = false;
  const stop = (): void => {
    if (over) return;
    over = true;
    signIn.cancel();
  };
  const cancel = node('button', 'main-menu__ghost', copy.cancel);
  cancel.type = 'button';
  const giveUp = (): void => {
    stop();
    failed(null);
  };
  cancel.addEventListener('click', giveUp);
  win.show({ title: named(copy.title), body: [status, cancel], leave: giveUp, dispose: stop });
  void signIn.returned.then((result) => {
    if (over) return;
    over = true;
    if (result.ok) returned(result.value, signIn);
    else failed(result.error);
  });
}

/** The buttons of the services, or none. */
export function serviceButtons(
  services: readonly OutsideLogin[],
  go: (service: OutsideLogin) => void,
): readonly HTMLButtonElement[] {
  return services.map((service) => {
    const label = formatMessage(messages().account.continueWith, { service: SERVICE_NAMES[service] });
    const button = node('button', 'main-menu__ghost account-service', label);
    button.type = 'button';
    button.addEventListener('click', () => go(service));
    return button;
  });
}
