import type { DesktopAccount } from '@open-northland/platform/desktop-account';
import { describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_REQUEST_CHANNEL,
  CANCEL_OUTSIDE_CHANNEL,
  COMPLETE_OUTSIDE_CHANNEL,
  SIGN_IN_OUTSIDE_CHANNEL,
} from '../../src/account/channels.js';
import { serveAccount } from '../../src/account/serve.js';

const SERVER = 'https://api.example.org';
const ME = { method: 'GET', path: '/v1/auth/me' };

/** The account behind the shell's channels, called by a page of the name `from`. */
function served() {
  const reply = { status: 200 };
  const account = {
    request: vi.fn<DesktopAccount['request']>(async () => reply),
    signInOutside: vi.fn<DesktopAccount['signInOutside']>(async () => reply),
    completeOutside: vi.fn<DesktopAccount['completeOutside']>(async () => reply),
    cancelOutside: vi.fn<DesktopAccount['cancelOutside']>(async () => undefined),
  };
  const channels = new Map<string, (from: string, ...args: unknown[]) => unknown>();
  serveAccount<string>(
    { handle: (channel, listener) => channels.set(channel, listener) },
    (from) => from === 'game',
    account,
  );
  const call = async (channel: string, args: readonly unknown[], from = 'game'): Promise<unknown> =>
    channels.get(channel)?.(from, ...args);
  const untouched = (): void => {
    for (const method of Object.values(account)) expect(method).not.toHaveBeenCalled();
  };
  return { account, call, untouched };
}

describe('the account as the shell serves it to the page', () => {
  it('goes by the arguments of the game', async () => {
    const { account, call } = served();
    await expect(call(ACCOUNT_REQUEST_CHANNEL, [SERVER, ME])).resolves.toEqual({ status: 200 });
    expect(account.request).toHaveBeenCalledExactlyOnceWith(SERVER, ME);
    await call(SIGN_IN_OUTSIDE_CHANNEL, [SERVER, 'google', null]);
    expect(account.signInOutside).toHaveBeenLastCalledWith(SERVER, 'google', null);
    await call(SIGN_IN_OUTSIDE_CHANNEL, [SERVER, 'discord', { password: 'ox and cart', more: 1 }]);
    expect(account.signInOutside).toHaveBeenLastCalledWith(SERVER, 'discord', { password: 'ox and cart' });
    await call(COMPLETE_OUTSIDE_CHANNEL, ['Ogar', 1]);
    expect(account.completeOutside).toHaveBeenCalledExactlyOnceWith('Ogar', 1);
    await call(CANCEL_OUTSIDE_CHANNEL, []);
    expect(account.cancelOutside).toHaveBeenCalledOnce();
  });

  it.each([
    [ACCOUNT_REQUEST_CHANNEL, [SERVER, ME]],
    [SIGN_IN_OUTSIDE_CHANNEL, [SERVER, 'google', null]],
    [COMPLETE_OUTSIDE_CHANNEL, ['Ogar', 1]],
    [CANCEL_OUTSIDE_CHANNEL, []],
  ])('refuses any other page at %s', async (channel, args) => {
    const { call, untouched } = served();
    await expect(call(channel, args, 'stranger')).rejects.toThrow('Refused');
    untouched();
  });

  it.each<[string, readonly unknown[]]>([
    [ACCOUNT_REQUEST_CHANNEL, []],
    [ACCOUNT_REQUEST_CHANNEL, [null, ME]],
    [ACCOUNT_REQUEST_CHANNEL, [SERVER, { method: 'GET', path: '/v1/reports' }]],
    [SIGN_IN_OUTSIDE_CHANNEL, [{ href: SERVER }, 'google', null]],
    [SIGN_IN_OUTSIDE_CHANNEL, [SERVER, 'google/../evil', null]],
    [COMPLETE_OUTSIDE_CHANNEL, ['Ogar']],
    [COMPLETE_OUTSIDE_CHANNEL, [{ name: 'Ogar' }, 1]],
    [COMPLETE_OUTSIDE_CHANNEL, ['x'.repeat(2000), 1]],
  ])('refuses at %s what is no argument of it: %j', async (channel, args) => {
    const { call, untouched } = served();
    await expect(call(channel, args)).rejects.toThrow('Refused');
    untouched();
  });
});
