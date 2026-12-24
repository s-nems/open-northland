import { OUTSIDE_LOGINS } from '@open-northland/data';
import type { DesktopAccount } from '@open-northland/platform/desktop-account';
import {
  ACCOUNT_REQUEST_CHANNEL,
  CANCEL_OUTSIDE_CHANNEL,
  COMPLETE_OUTSIDE_CHANNEL,
  SIGN_IN_OUTSIDE_CHANNEL,
} from './channels.js';
import { parseServerRequest } from './request.js';

/** Electron's `ipcMain`, as far as it is used here. */
export interface IpcHandlers<Event> {
  handle(channel: string, listener: (event: Event, ...args: unknown[]) => unknown): void;
}

/** Far above any password or name; the server has the rules. */
const MAX_TYPED = 1024;
const isTyped = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_TYPED;

function linkingOf(raw: unknown): { readonly password?: string } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { password } = raw as Record<string, unknown>;
  return isTyped(password) ? { password } : {};
}

/** Serves `window.desktop.account` to the game's page alone and checks every argument. */
export function serveAccount<Event>(
  ipc: IpcHandlers<Event>,
  fromGame: (event: Event) => boolean,
  account: DesktopAccount,
): void {
  const handle = (channel: string, answer: (...args: unknown[]) => unknown): void =>
    ipc.handle(channel, (event, ...args) => {
      if (!fromGame(event)) throw new Error('Refused');
      return answer(...args);
    });
  handle(ACCOUNT_REQUEST_CHANNEL, (server, raw) => {
    const request = parseServerRequest(raw);
    if (typeof server !== 'string' || request === null) throw new Error('Refused');
    return account.request(server, request);
  });
  handle(SIGN_IN_OUTSIDE_CHANNEL, (server, name, linking) => {
    const provider = OUTSIDE_LOGINS.find((known) => known === name);
    if (typeof server !== 'string' || provider === undefined) throw new Error('Refused');
    return account.signInOutside(server, provider, linkingOf(linking));
  });
  handle(COMPLETE_OUTSIDE_CHANNEL, (name, terms) => {
    if (!isTyped(name) || typeof terms !== 'number') throw new Error('Refused');
    return account.completeOutside(name, terms);
  });
  handle(CANCEL_OUTSIDE_CHANNEL, () => account.cancelOutside());
}
