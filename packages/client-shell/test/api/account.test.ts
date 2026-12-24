import { type Account, RequestError } from '@open-northland/data';
import { describe, expect, it, vi } from 'vitest';
import { PlayerAccount } from '../../src/api/account.js';
import { ApiClient, type ApiReply, type ApiRequest, NO_ANSWER } from '../../src/api/client.js';
import { browserDoor } from '../../src/api/outside.js';

const OGAR: Account = {
  id: '0123456789abcdef',
  name: 'Ogar',
  createdAt: '2026-01-01T00:00:00.000Z',
  email: null,
  logins: ['password'],
};

/** An account over a server that answers by `answer`. */
function player(answer: (request: ApiRequest) => ApiReply | null, name: string | null = null) {
  const asked: ApiRequest[] = [];
  const send = async (request: ApiRequest): Promise<ApiReply> => {
    asked.push(request);
    const reply = answer(request);
    if (reply === null) throw new Error('no link');
    return reply;
  };
  const client = new ApiClient({ send, read: send, transport: async () => 'token' });
  const remembered = {
    name,
    read: () => remembered.name,
    write(next: string | null) {
      remembered.name = next;
    },
  };
  const account = new PlayerAccount({ client, remembered, outside: async () => null });
  return { account, client, asked, remembered };
}

describe('a call to the game server', () => {
  const call = { method: 'GET', path: '/v1/auth/me', answer: NO_ANSWER, refusal: RequestError } as const;

  it('tells a server that does not answer from one that says something unknown', async () => {
    const silent = player(() => null).client;
    await expect(silent.call(call)).resolves.toEqual({ ok: false, error: { error: 'unreachable' } });
    const newer = player(() => ({ status: 409, body: { error: 'inventedLater' } })).client;
    await expect(newer.call(call)).resolves.toEqual({ ok: false, error: { error: 'internal' } });
    const busy = { error: 'busy', retryAfterSeconds: 3 };
    const loaded = player(() => ({ status: 503, body: busy })).client;
    await expect(loaded.call(call)).resolves.toEqual({ ok: false, error: busy });
  });
});

describe('the account of the player', () => {
  it('shows the name of last time until the server is asked, and keeps the new one', async () => {
    const { account, asked, remembered } = player(() => ({ status: 200, body: { account: OGAR } }), 'Olaf');
    expect(account.name).toBe('Olaf');
    expect(asked).toEqual([]);
    await Promise.all([account.signedIn(), account.signedIn()]);
    expect(asked).toHaveLength(1);
    expect(account.name).toBe('Ogar');
    expect(remembered.name).toBe('Ogar');
  });

  it('keeps the name of last time while the server does not answer', async () => {
    const { account } = player(() => null, 'Ogar');
    await expect(account.signedIn()).resolves.toMatchObject({ ok: false });
    expect(account.name).toBe('Ogar');
    expect(account.current).toBeUndefined();
  });

  it('says how the page keeps its session when it signs in', async () => {
    const { account, asked } = player(() => ({ status: 200, body: { account: OGAR } }));
    const changed = vi.fn();
    account.subscribe(changed);
    await account.signIn({ name: 'Ogar', password: 'a long password' });
    expect(asked[0]?.body).toEqual({ name: 'Ogar', password: 'a long password', transport: 'token' });
    expect(account.current).toEqual(OGAR);
    expect(changed).toHaveBeenCalled();
  });

  it('is signed out as soon as any route says so', async () => {
    const { account, client } = player(({ path }) =>
      path === '/v1/auth/me'
        ? { status: 200, body: { account: OGAR } }
        : { status: 401, body: { error: 'signedOut' } },
    );
    await account.signedIn();
    await client.call({
      method: 'POST',
      path: '/v1/ranked/tickets',
      answer: NO_ANSWER,
      refusal: RequestError,
    });
    expect(account.current).toBeNull();
  });
});

describe('signing in through another service in the browser', () => {
  const begun = { url: 'https://service.example/sign-in', attempt: 'attempt-1' };

  function door(attempts: readonly ApiReply[], opens = true, url = begun.url) {
    const queue = [...attempts];
    const { client } = player(({ path }) =>
      path.endsWith('/begin') ? { status: 200, body: { ...begun, url } } : (queue.shift() ?? null),
    );
    const shown = { go: vi.fn(), close: vi.fn() };
    const open = browserDoor(client, { open: () => (opens ? shown : null), pause: async () => undefined });
    return { open, shown };
  }
  const pending = { status: 200, body: { state: 'pending' } };

  it('asks until the player is back, over a lost link too, and closes the window', async () => {
    const lost = { status: 503, body: { error: 'busy', retryAfterSeconds: 1 } };
    const done = { status: 200, body: { state: 'done', account: OGAR } };
    const { open, shown } = door([pending, lost, pending, done]);
    const { returned } = open('google', { blocked: () => undefined });
    await expect(returned).resolves.toEqual({ ok: true, value: { state: 'done', account: OGAR } });
    expect(shown.go).toHaveBeenCalledWith(begun.url);
    expect(shown.close).toHaveBeenCalled();
  });

  it('hands the address over when the browser blocks the window', async () => {
    const refused = { status: 403, body: { error: 'signInCancelled' } };
    const blocked = vi.fn();
    const { returned } = door([pending, refused], false).open('google', { blocked });
    await expect(returned).resolves.toEqual({ ok: false, error: { error: 'signInCancelled' } });
    expect(blocked).toHaveBeenCalledWith(begun.url);
  });

  it.each([
    'javascript:alert(document.domain)',
    'data:text/html,<script></script>',
    'http://service.example/sign-in',
    'http://localhost.example.org/',
    'mailto:somebody@service.example',
    '/sign-in',
  ])('opens no page at %s, whatever the server says', async (url) => {
    for (const opens of [true, false]) {
      const blocked = vi.fn();
      const { open, shown } = door([pending], opens, url);
      await expect(open('google', { blocked }).returned).resolves.toEqual({
        ok: false,
        error: { error: 'internal' },
      });
      expect(shown.go).not.toHaveBeenCalled();
      expect(blocked).not.toHaveBeenCalled();
    }
  });

  it('opens a page on this machine without TLS, as a service of a test has it', async () => {
    const { open, shown } = door([pending], true, 'http://127.0.0.1:9000/sign-in');
    await open('google', { blocked: () => undefined }).returned;
    expect(shown.go).toHaveBeenCalledWith('http://127.0.0.1:9000/sign-in');
  });
});
