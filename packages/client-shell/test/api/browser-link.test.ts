import { describe, expect, it } from 'vitest';
import { browserLink, cookiesReach } from '../../src/api/browser-link.js';
import { ApiClient, ForeignServerError } from '../../src/api/client.js';
import { RankedApi } from '../../src/api/ranked.js';

const memoryStorage = () => {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  };
};

const API = 'https://api.example.org';

interface Setting {
  /** The server's address at each request; the last one stays. */
  readonly bases?: readonly string[];
  readonly foreign?: string;
  readonly storage?: ReturnType<typeof memoryStorage>;
}

/** A link of a page at `page`, whose server answers `answers` in turn. */
function link(page: string, answers: readonly Response[], setting: Setting = {}) {
  const sent: RequestInit[] = [];
  const queue = [...answers];
  const { bases = [API], foreign = null, storage = memoryStorage() } = setting;
  const left = [...bases];
  const api = browserLink({
    page,
    storage: () => storage,
    base: async () => (left.length > 1 ? left.shift() : left[0]) ?? API,
    foreign: () => foreign,
    async fetch(_url, init) {
      sent.push(init ?? {});
      return queue.shift() ?? new Response(null, { status: 204 });
    },
  });
  const tokens = () => sent.map(({ headers }) => new Headers(headers).get('authorization'));
  return { api, sent, storage, tokens };
}

const SIGN_IN = { method: 'POST', path: '/v1/auth/login', body: {} } as const;
const ME = { method: 'GET', path: '/v1/auth/me' } as const;

describe('the link of a page in a browser', () => {
  it('counts on the session cookie only where the browser sends it', () => {
    expect(cookiesReach('https://game.example.org/', 'https://api.example.org')).toBe(true);
    expect(cookiesReach('http://localhost:5173/', 'http://localhost:8790')).toBe(true);
    expect(cookiesReach('http://localhost:5173/', 'http://127.0.0.1:8790')).toBe(false);
    expect(cookiesReach('http://localhost:5173/', 'https://api.example.org')).toBe(false);
    expect(cookiesReach('https://game.example.org/', 'https://api.example.com')).toBe(false);
    // Without TLS the server's cookie needs a loopback address.
    expect(cookiesReach('http://192.168.1.5:5173/', 'http://192.168.1.5:8790')).toBe(false);
  });

  it('leaves the session to the cookie on the same site', async () => {
    const { api, sent, tokens } = link('https://game.example.org/', [Response.json({ account: {} })]);
    await expect(api.transport()).resolves.toBe('cookie');
    await api.send(SIGN_IN);
    expect(sent[0]?.credentials).toBe('include');
    expect(tokens()).toEqual([null]);
  });

  it('holds a token for the tab on another site, and drops it with the session', async () => {
    const { api, storage, tokens } = link('http://localhost:5173/', [
      Response.json({ account: {}, token: 'the-token' }),
      Response.json({ account: {} }),
      Response.json({ error: 'signedOut' }, { status: 401 }),
    ]);
    await expect(api.transport()).resolves.toBe('token');
    await expect(api.send(SIGN_IN)).resolves.toEqual({ status: 200, body: { account: {} } });
    await api.send(ME);
    await api.send(ME);
    await api.send(ME);
    expect(tokens()).toEqual([null, 'Bearer the-token', 'Bearer the-token', null]);
    expect(storage.held.size).toBe(0);
  });

  it('gives a token to no server but the one it is from', async () => {
    const page = 'http://localhost:5173/';
    const storage = memoryStorage();
    const first = link(page, [Response.json({ token: 'the-token' })], { storage });
    await first.api.send(SIGN_IN);
    // The same tab, opened again through a link to another server, which also claims the session is over.
    const other = link(page, [Response.json({ error: 'signedOut' }, { status: 401 })], {
      storage,
      bases: ['http://127.0.0.1:9'],
    });
    await other.api.send(ME);
    expect(other.tokens()).toEqual([null]);
    const back = link(page, [], { storage });
    await back.api.send(ME);
    expect(back.tokens()).toEqual(['Bearer the-token']);
  });

  it('keeps who the player is from a server only a link names, and still reads from it', async () => {
    const foreign = 'https://evil.example';
    const { api, sent } = link('https://game.example.org/', [Response.json({ maps: [] })], {
      bases: [foreign],
      foreign,
    });
    const ranked = new RankedApi(new ApiClient(api));
    await expect(ranked.ticket({ for: 'entry', address: 'wss://eu.example' })).resolves.toEqual({
      ok: false,
      error: { error: 'foreignServer', server: foreign },
    });
    await expect(api.transport()).rejects.toThrow(ForeignServerError);
    expect(sent).toEqual([]);
    await ranked.config();
    expect(sent.map(({ credentials }) => credentials)).toEqual(['omit']);
  });

  it('follows no redirect with a password or a session', async () => {
    const { api, sent } = link('https://game.example.org/', []);
    await api.send(SIGN_IN);
    expect(sent[0]?.redirect).toBe('error');
  });
});
