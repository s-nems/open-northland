import { describe, expect, it } from 'vitest';
import { browserLink, cookiesReach } from '../../src/api/browser-link.js';

const memoryStorage = () => {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
    removeItem: (key: string) => void held.delete(key),
  };
};

/** A link of a page at `page`, whose server answers `answers` in turn. */
function link(page: string, answers: readonly Response[]) {
  const sent: RequestInit[] = [];
  const queue = [...answers];
  const storage = memoryStorage();
  const api = browserLink({
    page,
    storage,
    base: async () => 'https://api.example.org',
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
});
