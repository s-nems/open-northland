import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { ApiRefusal } from '@open-northland/client-shell/api/client';
import type { OutsideDoor, OutsideReturn, OutsideSignIn } from '@open-northland/client-shell/api/outside';
import type { AccountError, AuthFeatures, OutsideLogin } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import type { AccountWindow } from './window.js';

/** What the services call themselves, in every language. */
export const SERVICE_NAMES: Readonly<Record<OutsideLogin, string>> = { google: 'Google', discord: 'Discord' };

/** The game's own small drawings, by which a player knows a service again: a ring open to a bar in the four
 *  colours of Google, the face of a gamepad for Discord. */
const SERVICE_MARKS: Readonly<Record<OutsideLogin, string>> = {
  google:
    '<svg aria-hidden="true" class="account-service__mark" viewBox="0 0 24 24"><path stroke="#e8604f" d="M5.2 8.1A7.9 7.9 0 0 1 17.6 6.4"/><path stroke="#eebb45" d="M5.2 15.9A7.9 7.9 0 0 1 5.2 8.1"/><path stroke="#5db36c" d="M17.1 18A7.9 7.9 0 0 1 5.2 15.9"/><path stroke="#6c9ded" d="M12.6 12h7.3A7.9 7.9 0 0 1 17.1 18"/></svg>',
  discord:
    '<svg aria-hidden="true" class="account-service__mark" viewBox="0 0 24 24"><path stroke="#8f9af5" d="M8.7 5.5c-1.5.2-2.8.7-4 1.3C3 9.9 2.3 13.1 2.6 16.5c1.5 1.2 3.2 2 5 2.3l1.1-2.2c2.2.6 4.4.6 6.6 0l1.1 2.2c1.8-.3 3.5-1.1 5-2.3.3-3.4-.4-6.6-2.1-9.7-1.2-.6-2.5-1.1-4-1.3l-.7 1.4c-1.7-.3-3.5-.3-5.2 0ZM9 11.7v1.2M15 11.7v1.2"/></svg>',
};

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

/** The buttons of the services over the form for a password, with the word between them; none without a
 *  service. `label` has the place `{service}`. */
export function waysOutside(
  services: readonly OutsideLogin[],
  label: string,
  go: (service: OutsideLogin) => void,
): readonly HTMLElement[] {
  if (services.length === 0) return [];
  const copy = messages().account;
  const buttons = services.map((service) => {
    const button = node('button', 'main-menu__ghost account-service');
    button.type = 'button';
    button.innerHTML = SERVICE_MARKS[service];
    button.append(node('span', '', formatMessage(label, { service: SERVICE_NAMES[service] })));
    button.addEventListener('click', () => go(service));
    return button;
  });
  const list = node('div', 'account-services');
  list.append(...buttons);
  return [list, node('p', 'account-window__or', copy.or)];
}
