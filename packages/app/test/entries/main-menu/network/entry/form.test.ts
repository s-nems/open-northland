// @vitest-environment jsdom

import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages } from '@open-northland/i18n';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { entryForm } from '../../../../../src/entries/main-menu/network/entry/form.js';

const OFFICIAL = 'ws://official.test/';
const forms: Array<ReturnType<typeof entryForm>> = [];

type Deps = Parameters<typeof entryForm>[0];
type Account = Deps['player'];
const nobody: Account = { name: null, subscribe: () => () => undefined };

function form(
  initial: string | null,
  player: Account = nobody,
): ReturnType<typeof entryForm> & { readonly deps: Deps } {
  const deps: Deps = {
    initialAddress: initial,
    isOfficial: (address) => address === OFFICIAL,
    player,
    openAccount: vi.fn(),
    serverChanged: vi.fn(),
    enter: vi.fn(),
    giveUp: vi.fn(),
  };
  const view = entryForm(deps);
  forms.push(view);
  document.body.append(view.element);
  return Object.assign(view, { deps });
}

const shown = (part: Element | null | undefined): boolean =>
  part != null && part.closest('[hidden]') === null;

let stored: Pick<ReturnType<typeof readStoredSettings>, 'netCustomRelayUrl' | 'netNick'>;
beforeEach(() => {
  const { netCustomRelayUrl, netNick } = readStoredSettings();
  stored = { netCustomRelayUrl, netNick };
  patchStoredSettings({ netCustomRelayUrl: null, netNick: null });
});
afterEach(() => {
  for (const view of forms.splice(0)) view.dispose();
  patchStoredSettings(stored);
  document.body.replaceChildren();
});

it('leads into the official lobby unless the player named a server, by its address or by a link', () => {
  const view = form(null);
  expect([view.server(), shown(view.address)]).toEqual([null, false]);
  view.nameServer();
  view.address.value = '  ws://localhost:8768  ';
  view.address.dispatchEvent(new Event('change'));
  expect(form(null).server()).toBe('ws://localhost:8768');
  view.address.value = 'invalid';
  view.rememberServer();
  expect(form(null).server()).toBe('ws://localhost:8768');
  const linked = form('ws://localhost:9000');
  expect([linked.server(), shown(linked.address)]).toEqual(['ws://localhost:9000', true]);
  // Where the screen goes by itself is no choice of the player's.
  linked.showServer(null);
  expect([linked.server(), shown(linked.address)]).toEqual([null, false]);
  expect(readStoredSettings().netCustomRelayUrl).toBe('ws://localhost:8768');
});

it('calls a player by the account signed in to, unless they go by another nick', () => {
  const player = { name: null as string | null, tell: (): void => undefined };
  const account: Account = {
    get name() {
      return player.name;
    },
    subscribe(listener) {
      player.tell = listener;
      return () => undefined;
    },
  };
  const become = (name: string | null): void => {
    player.name = name;
    player.tell();
  };
  const view = form(null, account);
  become('Ogar');
  expect(view.nick.value).toBe('Ogar');
  become(null);
  expect(view.nick.value).toBe('');
  view.nick.value = 'Bjorn';
  become('Ogar');
  expect(view.nick.value).toBe('Bjorn');
  expect(form(null, account).nick.value).toBe('Ogar');
  patchStoredSettings({ netNick: 'Astrid' });
  expect(form(null, account).nick.value).toBe('Astrid');
});

it('asks for no nick of a player who comes by the account, and shows where the account stands', () => {
  const view = form(null, { name: 'Ogar', subscribe: () => () => undefined });
  const { networkRanked, network } = messages();
  expect(shown(view.nick)).toBe(true);
  view.come('account');
  expect(shown(view.nick)).toBe(false);
  expect(view.nick.required).toBe(false);
  const text = () => view.element.querySelector('.network-entry__who')?.textContent;
  expect(text()).toContain('Ogar');
  expect(shown(view.element.querySelector('.network-entry__standing'))).toBe(false);
  view.showStanding({
    account: 'a',
    name: 'Ogar',
    standing: { place: 3, rating: 1607, games: 9, won: 8, lost: 1 },
  } as unknown as Parameters<typeof view.showStanding>[0]);
  expect(text()).toContain(networkRanked.own.place.replace('{place}', '3'));
  view.element.requestSubmit();
  expect(view.deps.enter).toHaveBeenCalledOnce();
  view.lock(true);
  const submit = view.element.querySelector<HTMLButtonElement>('[type="submit"]');
  expect([submit?.disabled, submit?.textContent]).toEqual([true, network.connecting]);
});

it('takes no official server for one of the player', () => {
  patchStoredSettings({ netCustomRelayUrl: OFFICIAL });
  const view = form(null);
  view.nameServer();
  expect(view.address.value).toBe('');
  view.address.value = OFFICIAL;
  view.rememberServer();
  expect(readStoredSettings().netCustomRelayUrl).toBeNull();
});

it('swaps the lobby for the address of a server of the player and back', () => {
  const view = form(null);
  const { entry } = messages().network;
  const press = (label: string): void =>
    [...view.element.querySelectorAll('button')].find(({ textContent }) => textContent === label)?.click();
  press(entry.otherServer);
  expect([view.address.value, shown(view.address)]).toEqual(['', true]);
  expect(document.activeElement).toBe(view.address);
  view.address.value = 'ws://localhost:8768';
  view.address.dispatchEvent(new Event('change'));
  expect(readStoredSettings().netCustomRelayUrl).toBe('ws://localhost:8768');
  press(entry.officialLobby);
  expect([view.server(), shown(view.address)]).toEqual([null, false]);
  expect(readStoredSettings().netCustomRelayUrl).toBeNull();
  expect(view.deps.serverChanged).toHaveBeenCalledTimes(3);
});
