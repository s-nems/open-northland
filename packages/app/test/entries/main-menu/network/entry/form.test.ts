// @vitest-environment jsdom

import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages } from '@open-northland/i18n';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { entryForm } from '../../../../../src/entries/main-menu/network/entry/form.js';
import type { RelayPing } from '../../../../../src/entries/main-menu/network/server/ping.js';
import { RELAY_REGIONS } from '../../../../../src/entries/main-menu/network/server/regions.js';

const [EUROPE, ASIA] = RELAY_REGIONS.map((region) => region.url);
const OFFICIAL = 'ws://official.test/';
const forms: Array<ReturnType<typeof entryForm>> = [];

/** Each region answers after the ping its URL is given, or never answers when absent. */
function pings(table: Readonly<Record<string, number | null>>): RelayPing {
  return async (url) => table[url] ?? null;
}

type Deps = Parameters<typeof entryForm>[0];
type Account = Deps['player'];
const nobody: Account = { name: null, subscribe: () => () => undefined };

function form(
  initial: string | null,
  ping: RelayPing = pings({}),
  player: Account = nobody,
): ReturnType<typeof entryForm> & { readonly deps: Deps } {
  const deps: Deps = {
    initialAddress: initial,
    ping,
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

function regionCard(view: ReturnType<typeof entryForm>, url: string | undefined): HTMLButtonElement {
  const id = RELAY_REGIONS.find((region) => region.url === url)?.id;
  const card = view.element.querySelector<HTMLButtonElement>(`[data-region="${id}"]`);
  if (card === null) throw new Error(`no card for ${url}`);
  return card;
}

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

it('selects the region with the lower ping on entry and shows each reading', async () => {
  const view = form(null, pings({ [EUROPE ?? '']: 140, [ASIA ?? '']: 35 }));
  await vi.waitFor(() => expect(view.address.value).toBe(ASIA));
  expect(regionCard(view, ASIA).getAttribute('aria-checked')).toBe('true');
  expect(regionCard(view, EUROPE).getAttribute('aria-checked')).toBe('false');
  expect(regionCard(view, ASIA).textContent).toContain('35 ms');
  expect(shown(view.address)).toBe(false);
});

it('keeps a region the player picked before the pings answered', async () => {
  let answer: (ms: number) => void = () => undefined;
  const view = form(null, (url) =>
    url === ASIA ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(200),
  );
  regionCard(view, EUROPE).click();
  answer(20);
  await vi.waitFor(() => expect(regionCard(view, ASIA).textContent).toContain('20 ms'));
  expect(view.address.value).toBe(EUROPE);
});

it('remembers only a custom address and leaves a URL override alone', async () => {
  const view = form(null);
  view.address.value = '  ws://localhost:8768  ';
  view.address.dispatchEvent(new Event('input'));
  view.address.dispatchEvent(new Event('change'));
  expect(form(null).address.value).toBe('ws://localhost:8768');
  view.address.value = 'invalid';
  view.rememberServer();
  expect(form(null).address.value).toBe('ws://localhost:8768');
  regionCard(view, ASIA).click();
  expect(view.address.value).toBe(ASIA);
  expect(readStoredSettings().netCustomRelayUrl).toBeNull();
  const override = form('ws://localhost:9000', pings({ [ASIA ?? '']: 10 }));
  await vi.waitFor(() => expect(regionCard(override, ASIA).textContent).toContain('10 ms'));
  expect(override.address.value).toBe('ws://localhost:9000');
  expect(shown(override.address)).toBe(true);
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
  const view = form(null, pings({}), account);
  become('Ogar');
  expect(view.nick.value).toBe('Ogar');
  become(null);
  expect(view.nick.value).toBe('');
  view.nick.value = 'Bjorn';
  become('Ogar');
  expect(view.nick.value).toBe('Bjorn');
  expect(form(null, pings({}), account).nick.value).toBe('Ogar');
  patchStoredSettings({ netNick: 'Astrid' });
  expect(form(null, pings({}), account).nick.value).toBe('Astrid');
});

it('asks for no nick of a player who comes by the account, and shows where the account stands', () => {
  const view = form(null, pings({}), { name: 'Ogar', subscribe: () => () => undefined });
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

it('gives no official server for one of the player', () => {
  patchStoredSettings({ netCustomRelayUrl: OFFICIAL });
  const view = form(null);
  view.nameServer();
  expect(view.address.value).toBe('');
});

it('swaps the regions for the address of a server of the player and back', () => {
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
  press(entry.officialServers);
  expect([view.address.value, shown(view.address)]).toEqual([EUROPE, false]);
  expect(readStoredSettings().netCustomRelayUrl).toBeNull();
  expect(view.deps.serverChanged).toHaveBeenCalledTimes(3);
});
