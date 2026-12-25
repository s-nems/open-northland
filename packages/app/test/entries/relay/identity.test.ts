import { afterEach, expect, it, vi } from 'vitest';
import {
  isOwnToken,
  keepOffPlayedSeat,
  relayIdentity,
  reloadedIdentity,
  rememberNick,
} from '../../../src/entries/relay/identity.js';

afterEach(() => vi.unstubAllGlobals());

/** A storage over `kept`, as far as identities use one. */
const storageOf = (kept: Map<string, string>) => ({
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => kept.set(key, value),
  removeItem: (key: string) => kept.delete(key),
});

it('keeps one reconnect token per normalized relay endpoint and the nick across them', () => {
  const storage = new Map<string, string>([['open-northland.settings', JSON.stringify({ netNick: 'Ania' })]]);
  vi.stubGlobal('window', { localStorage: storageOf(storage), sessionStorage: storageOf(new Map()) });
  const trusted = relayIdentity('wss://trusted.example:443/relay', null);
  const repeat = relayIdentity('wss://TRUSTED.example/relay?room=another', null);
  const other = relayIdentity('wss://other.example/relay', null);
  const otherPath = relayIdentity('wss://trusted.example/other', null);
  expect(trusted).toEqual(repeat);
  expect(trusted.nick).toBe('Ania');
  expect(other.token).not.toBe(trusted.token);
  expect(otherPath.token).not.toBe(trusted.token);
  // The name of an account goes to its relay and leaves the player's own nick alone.
  expect(relayIdentity('wss://trusted.example/relay', ' Bartek ').nick).toBe('Bartek');
  expect(relayIdentity('wss://other.example/relay', null).nick).toBe('Ania');
  rememberNick('Bartek');
  expect(relayIdentity('wss://other.example/relay', null).nick).toBe('Bartek');
});

it('gives each account of the browser a token of its own, and a game its own back after a reload', () => {
  const [url, machine] = ['wss://accounts.example/', new Map<string, string>()];
  const tab = () => ({ localStorage: storageOf(machine), sessionStorage: storageOf(new Map()) });
  const [one, other] = [tab(), tab()];
  vi.stubGlobal('window', one);
  const ania = relayIdentity(url, 'Ania', 'account-a').token;
  expect(reloadedIdentity(url, null).token).toBe(ania);
  // Bartek signs in on the same machine, in another tab.
  vi.stubGlobal('window', other);
  const bartek = relayIdentity(url, 'Bartek', 'account-b').token;
  const nameless = relayIdentity('wss://own.example/', 'Celina').token;
  expect(new Set([ania, bartek, nameless, relayIdentity(url, 'Dorota').token]).size).toBe(4);
  expect(relayIdentity(url, 'Ania', 'account-a').token).toBe(ania);
  expect([isOwnToken(url, 'account-a', ania), isOwnToken(url, 'account-b', ania)]).toEqual([true, false]);
  vi.stubGlobal('window', one);
  expect(reloadedIdentity(url, null).token).toBe(ania);
  expect(reloadedIdentity('wss://own.example/', null).token).toBe(nameless);
});

it('goes by a token of its own in a tab beside the one that plays on the shared one, a reload included', async () => {
  const [url, machine] = ['wss://seats.example/', new Map<string, string>()];
  const tab = { localStorage: storageOf(machine), sessionStorage: storageOf(new Map()) };
  vi.stubGlobal('window', tab);
  const shared = relayIdentity(url, 'Ania', 'account-a').token;
  const playing = new Set<string>();
  vi.stubGlobal('navigator', {
    languages: ['en'],
    locks: { query: async () => ({ held: [...playing].map((name) => ({ name })) }) },
  });
  await keepOffPlayedSeat(url, 'account-a');
  expect(relayIdentity(url, 'Ania', 'account-a').token).toBe(shared);
  playing.add(`open-northland.seat:${shared}`);
  await keepOffPlayedSeat(url, 'account-a');
  const apart = relayIdentity(url, 'Ania', 'account-a').token;
  expect(apart).not.toBe(shared);
  expect(isOwnToken(url, 'account-a', shared)).toBe(false);
  await keepOffPlayedSeat(url, 'account-a');
  expect(relayIdentity(url, 'Ania', 'account-a').token).toBe(apart);
  // The document's memory is gone, the tab's own storage is not.
  vi.resetModules();
  const reloaded = await import('../../../src/entries/relay/identity.js');
  expect(reloaded.reloadedIdentity(url, null).token).toBe(apart);
  vi.stubGlobal('window', { ...tab, sessionStorage: storageOf(new Map()) });
  vi.resetModules();
  const another = await import('../../../src/entries/relay/identity.js');
  expect(another.relayIdentity(url, 'Ania', 'account-a').token).toBe(shared);
});
