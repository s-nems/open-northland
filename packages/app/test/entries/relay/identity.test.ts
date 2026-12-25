import { afterEach, describe, expect, it, vi } from 'vitest';
import { relayIdentity, rememberNick } from '../../../src/entries/relay/identity.js';
import { browserLocks } from '../../support/page-locks.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

describe('on an official relay', () => {
  const URL = 'wss://official.example/';

  /** One browser, whose pages each have a document, a tab and an end of its locks of their own. */
  function browser() {
    const localStorage = storageOf(new Map());
    const locks = browserLocks();
    /** A page in the tab that keeps `tab`, on the screen from now on. */
    return async function open(tab = new Map<string, string>()) {
      const end = locks();
      vi.stubGlobal('window', { localStorage, sessionStorage: storageOf(tab) });
      vi.stubGlobal('navigator', { languages: ['en'], locks: end.locks });
      vi.resetModules();
      const identity = await import('../../../src/entries/relay/identity.js');
      const { ownToken } = await import('../../../src/net/own-token.js');
      return {
        ...identity,
        ownToken,
        tab,
        close: end.close,
        token: async (account: string | null) => (await identity.pageIdentity(URL, 'Ania', account)).token,
      };
    };
  }

  it('goes by a token of its own on each page, the same after a reload', async () => {
    const open = browser();
    const one = await open();
    const token = await one.token('account-a');
    expect(await one.token('account-a')).toBe(token);
    const beside = await open();
    expect(await beside.token('account-a')).not.toBe(token);
    // Unloading, it lets go a moment after the page that follows it asks.
    setTimeout(one.close, 20);
    const reloaded = await open(one.tab);
    expect(await reloaded.reloadedIdentity(URL, 'Ania')).toEqual({
      token,
      nick: 'Ania',
      account: 'account-a',
    });
    expect(await reloaded.token('account-a')).toBe(token);
  });

  it('gets a token of its own on a copied tab, which takes no game over by its reload', async () => {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(10));
    const open = browser();
    const one = await open();
    const token = await one.token('account-a');
    const copied = await open(new Map(one.tab));
    expect(await copied.reloadedIdentity(URL, 'Ania')).toBeNull();
    const other = await copied.token('account-a');
    expect(other).not.toBe(token);
    expect((await copied.reloadedIdentity(URL, 'Ania'))?.token).toBe(other);
  });

  it('gets another token for another account, and none of them on a relay that is not official', async () => {
    const page = await browser()();
    const ania = await page.token('account-a');
    const bartek = await page.token('account-b');
    const nameless = await page.token(null);
    const own = page.relayIdentity(URL, 'Ania');
    expect(new Set([ania, bartek, nameless, own.token]).size).toBe(4);
    expect(await page.reloadedIdentity('wss://home.example/', 'Ania')).toEqual(
      page.relayIdentity('wss://home.example/', 'Ania'),
    );
  });

  it('goes for a seat by the token of the page that is gone, and never by that of one alive', async () => {
    const open = browser();
    const playing = await open();
    const token = await playing.token('account-a');
    const beside = await open();
    await beside.token('account-a');
    expect(await beside.ownToken(token)).toBe(false);
    playing.close();
    expect(await beside.ownToken(token)).toBe(true);
    beside.goBy({ relay: URL, account: 'account-a', token });
    expect(await beside.token('account-a')).toBe(token);
  });

  it('tells no pages apart where the browser has no locks', async () => {
    const page = await browser()();
    vi.stubGlobal('navigator', { languages: ['en'] });
    const token = await page.token('account-a');
    expect(await page.token('account-a')).toBe(token);
  });
});
