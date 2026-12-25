import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import type { Account, AccountSession, AuthFeatures, OutsideLogin } from '@open-northland/data';
import { bcp47Tag, formatMessage, messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { formatAgo } from '../network/hall/model.js';
import { offeredServices, SERVICE_NAMES } from './outside.js';
import { longDate, problemOf } from './problems.js';

/** Where the buttons of the overview lead. */
export interface OverviewActions {
  rename(): void;
  changePassword(): void;
  connect(service: OutsideLogin): void;
  disconnect(service: OutsideLogin): void;
  setEmail(): void;
  confirmEmail(): void;
  signOut(): void;
  delete(): void;
}

function smallButton(text: string, action: () => void, label = text): HTMLButtonElement {
  const button = node('button', 'main-menu__ghost account-row__button', text);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.addEventListener('click', action);
  return button;
}

function row(name: string, value: string, buttons: readonly HTMLButtonElement[]): HTMLElement {
  const element = node('li', 'account-row');
  const text = node('div', 'account-row__text');
  text.append(node('span', 'account-row__name', name), node('span', 'account-row__value', value));
  const actions = node('div', 'account-row__actions');
  actions.append(...buttons);
  element.append(text, actions);
  return element;
}

function section(title: string, rows: readonly HTMLElement[], note?: string): HTMLElement {
  const element = node('section', 'account-section');
  const list = node('ul', 'account-section__rows');
  list.append(...rows);
  element.append(node('h3', 'account-section__title', title), list);
  if (note !== undefined) element.append(node('p', 'account-window__muted', note));
  return element;
}

/** The account at a glance, each part with the button that changes it. */
export function accountOverview(
  player: PlayerAccount,
  account: Account,
  features: AuthFeatures,
  actions: OverviewActions,
): readonly HTMLElement[] {
  const copy = messages().account;
  const { manage } = copy;

  const who = node('div', 'account-who');
  const name = node('bdi', 'account-who__name', account.name);
  const since = formatMessage(manage.since, { date: longDate(account.createdAt) });
  const names = node('div', 'account-row__text is-stacked');
  names.append(name, node('span', 'account-row__value', since));
  who.append(names, smallButton(manage.changeName, actions.rename));

  const hasPassword = account.logins.includes('password');
  // A password needs an address on the account, which a server without mail cannot confirm.
  const mayHavePassword = account.email !== null || features.email;
  const setPassword = smallButton(
    hasPassword ? manage.change : manage.add,
    actions.changePassword,
    hasPassword ? manage.changePassword : manage.setPassword,
  );
  const password = row(
    copy.password,
    hasPassword ? manage.passwordSet : manage.passwordNone,
    mayHavePassword ? [setPassword] : [],
  );
  const offered = offeredServices(features);
  const services = (['google', 'discord'] as const).flatMap((service) => {
    const connected = account.logins.includes(service);
    if (!connected && !offered.includes(service)) return [];
    const named = (text: string): string => formatMessage(text, { service: SERVICE_NAMES[service] });
    // The last way in cannot go, or nobody could sign in again.
    const change = connected
      ? account.logins.length > 1
        ? [smallButton(manage.disconnect, () => actions.disconnect(service), named(manage.disconnectTitle))]
        : []
      : [smallButton(manage.connect, () => actions.connect(service), named(manage.connectTitle))];
    return [row(SERVICE_NAMES[service], connected ? manage.connected : manage.notConnected, change)];
  });

  const devices = node('section', 'account-section');
  devices.append(node('h3', 'account-section__title', manage.devices));
  void showDevices(player, devices);

  const end = node('div', 'account-window__end');
  const erase = node('button', 'account-link is-danger', copy.delete.open);
  erase.type = 'button';
  erase.addEventListener('click', actions.delete);
  const leave = node('button', 'main-menu__ghost', copy.signOut);
  leave.type = 'button';
  leave.addEventListener('click', actions.signOut);
  end.append(leave, erase);
  const waysIn = section(
    manage.waysIn,
    [...emailRows(account, features, actions), password, ...services],
    mayHavePassword ? manage.emailWhy : undefined,
  );
  return [who, waysIn, devices, end];
}

/** The confirmed address, and under it one that waits for its code. */
function emailRows(
  { email, nextEmail }: Account,
  features: AuthFeatures,
  actions: OverviewActions,
): readonly HTMLElement[] {
  if (email === null && !features.email) return [];
  const copy = messages().account;
  const { manage } = copy;
  const set =
    email === null
      ? smallButton(manage.add, actions.setEmail, manage.addEmail)
      : smallButton(manage.change, actions.setEmail, manage.changeEmail);
  const rows = [row(copy.email, email ?? manage.emailNone, features.email ? [set] : [])];
  if (nextEmail !== null) {
    rows.push(row(manage.nextEmail, nextEmail, [smallButton(manage.enterCode, actions.confirmEmail)]));
  }
  return rows;
}

/** Fills `section` with the places the account is signed in at, which only the server knows. */
async function showDevices(player: PlayerAccount, section: HTMLElement): Promise<void> {
  const copy = messages().account;
  const { manage } = copy;
  const status = node('p', 'account-window__muted', copy.connecting);
  status.setAttribute('role', 'status');
  const [title] = section.children;
  section.replaceChildren(...(title === undefined ? [] : [title]), status);
  const asked = await player.sessions();
  if (!asked.ok) {
    status.textContent = problemOf(asked.error).text;
    return;
  }
  const sessions = asked.value;
  const endAll = async (ended: readonly AccountSession[], button: HTMLButtonElement): Promise<void> => {
    button.disabled = true;
    for (const { id } of ended) {
      const done = await player.endSession(id);
      // Already gone is as good as ended.
      if (!done.ok && done.error.error !== 'notFound') {
        status.textContent = problemOf(done.error).text;
        button.disabled = false;
        return;
      }
    }
    await showDevices(player, section);
  };
  const list = node('ul', 'account-section__rows');
  for (const session of sessions) {
    const place = session.transport === 'token' ? manage.desktop : manage.browser;
    const ago = formatAgo(Date.parse(session.lastSeenAt), Date.now(), bcp47Tag()) ?? manage.justNow;
    const used = session.current ? manage.here : formatMessage(manage.lastUsed, { ago });
    const end = smallButton(copy.signOut, () => void endAll([session], end));
    list.append(row(place, used, session.current ? [] : [end]));
  }
  const others = sessions.filter(({ current }) => !current);
  const all = smallButton(manage.endOthers, () => void endAll(others, all));
  status.textContent = '';
  section.append(list, ...(others.length > 1 ? [all] : []));
}
