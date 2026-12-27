// @vitest-environment jsdom

import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH } from '@open-northland/net-protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { serverDialog } from '../../../../../src/entries/main-menu/network/entry/server-dialog.js';

const copy = messages().network;

let stored: string | null = null;
beforeEach(() => {
  stored = readStoredSettings().netNick;
  patchStoredSettings({ netNick: null });
});
afterEach(() => {
  patchStoredSettings({ netNick: stored });
  document.body.replaceChildren();
});

function opened(name: string | null = null) {
  const [tell, connect, closed] = [vi.fn(), vi.fn(), vi.fn()];
  const dialog = serverDialog({
    anchor: document.body,
    player: { name },
    address: '',
    tell,
    connect,
    closed,
  });
  const [address, nick] = document.querySelectorAll<HTMLInputElement>('.network-server .network-input');
  if (address === undefined || nick === undefined) throw new Error('no fields');
  const send = (to: string, by: string): void => {
    address.value = to;
    nick.value = by;
    address.form?.requestSubmit();
  };
  return { dialog, tell, connect, closed, address, nick, send };
}

it('goes to an address of a server by a nick it can take, which it keeps', () => {
  const { tell, connect, send } = opened();
  send('home.test', 'Bjorn');
  expect(tell).toHaveBeenLastCalledWith(copy.invalidServer);
  send('ws://home.test', '  ');
  expect(tell).toHaveBeenLastCalledWith(formatMessage(copy.invalidNick, { max: MAX_NICK_LENGTH }));
  expect(connect).not.toHaveBeenCalled();
  send('  ws://home.test  ', ' Bjorn ');
  expect(connect).toHaveBeenCalledExactlyOnceWith('ws://home.test/');
  expect(readStoredSettings().netNick).toBe('Bjorn');
});

it('offers the nick the player went by last, and before any the name of their account', () => {
  const { nick, dialog, closed } = opened('Ogar');
  expect(nick.value).toBe('Ogar');
  dialog.close();
  expect(closed).toHaveBeenCalledOnce();
  patchStoredSettings({ netNick: 'Astrid' });
  expect(opened('Ogar').nick.value).toBe('Astrid');
});
