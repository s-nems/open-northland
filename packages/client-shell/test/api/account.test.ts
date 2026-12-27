import { type Account, RequestError } from '@open-northland/data';
import type { ApiReply, ApiRequest } from '@open-northland/platform/api-request';
import { describe, expect, it, vi } from 'vitest';
import { type AwaitedCode, type KnownAccount, PlayerAccount } from '../../src/api/account.js';
import { ApiClient, NO_ANSWER } from '../../src/api/client.js';
import { browserDoor } from '../../src/api/outside.js';

const OGAR: Account = {
  id: '0123456789abcdef',
  name: 'Ogar',
  createdAt: '2026-01-01T00:00:00.000Z',
  email: null,
  nextEmail: null,
  logins: ['password'],
};

/** What the page keeps, over a reload too. */
function keeps<Value>(last: Value | null = null) {
  const kept = {
    last,
    read: () => kept.last,
    write(next: Value | null) {
      kept.last = next;
    },
  };
  return kept;
}

/** An account over a server that answers by `answer`. */
function player(
  answer: (request: ApiRequest) => ApiReply | null,
  last: KnownAccount | null = null,
  awaited = keeps<AwaitedCode>(),
) {
  const asked: ApiRequest[] = [];
  const send = async (request: ApiRequest): Promise<ApiReply> => {
    asked.push(request);
    const reply = answer(request);
    if (reply === null) throw new Error('no link');
    return reply;
  };
  const client = new ApiClient({ send, read: send, transport: async () => 'token' });
  const remembered = keeps(last);
  const account = new PlayerAccount({ client, remembered, awaited, outside: async () => null });
  return { account, client, asked, remembered, awaited };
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
    const { account, asked, remembered } = player(() => ({ status: 200, body: { account: OGAR } }), {
      id: 'another',
      name: 'Olaf',
    });
    expect([account.id, account.name]).toEqual(['another', 'Olaf']);
    expect(asked).toEqual([]);
    await Promise.all([account.signedIn(), account.signedIn()]);
    expect(asked).toHaveLength(1);
    expect(account.name).toBe('Ogar');
    expect(account.id).toBe(OGAR.id);
    expect(remembered.last).toEqual(OGAR);
  });

  it('keeps the name of last time while the server does not answer', async () => {
    const { account } = player(() => null, OGAR);
    await expect(account.signedIn()).resolves.toMatchObject({ ok: false });
    expect(account.name).toBe('Ogar');
    expect(account.current).toBeUndefined();
  });

  it('says how the page keeps its session when it signs in', async () => {
    const { account, asked } = player(() => ({ status: 200, body: { account: OGAR } }));
    const changed = vi.fn();
    account.subscribe(changed);
    await account.signIn({ login: 'Ogar', password: 'a long password' });
    expect(asked[0]?.body).toEqual({ login: 'Ogar', password: 'a long password', transport: 'token' });
    expect(account.current).toEqual(OGAR);
    expect(changed).toHaveBeenCalled();
  });

  it('waits for a mailed code as long as it works', async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const { account, asked } = player(({ path }) =>
        path.endsWith('/reset')
          ? { status: 200, body: { reset: 'reset-1' } }
          : { status: 403, body: { error: 'wrongCode' } },
      );
      await account.sendReset({ email: 'ogar@mail.example' });
      expect(account.mailedCode).toEqual({ for: 'reset', email: 'ogar@mail.example' });
      await account.confirmReset({ code: '123456', password: 'a long password' });
      expect(asked[1]?.body).toMatchObject({ reset: 'reset-1', code: '123456', transport: 'token' });
      expect(account.mailedCode).not.toBeNull();
      vi.setSystemTime(15 * 60_000);
      expect(account.mailedCode).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for the code over a reload too, until it ends or somebody is signed in', async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const answer = ({ path }: ApiRequest): ApiReply =>
        path.endsWith('/register')
          ? { status: 200, body: { registration: 'registration-1' } }
          : path === '/v1/auth/me'
            ? { status: 401, body: { error: 'signedOut' } }
            : { status: 200, body: { account: OGAR } };
      const { account, awaited } = player(answer);
      const typed = { name: 'Ogar', email: 'ogar@mail.example', password: 'a long password' };
      await account.register(typed);
      expect(JSON.stringify(awaited.last)).not.toContain(typed.password);
      const reloaded = player(answer, null, awaited);
      // The server says first that nobody is signed in.
      await reloaded.account.signedIn();
      expect(reloaded.account.mailedCode).toEqual({ for: 'signUp', name: typed.name, email: typed.email });
      const late = keeps(awaited.last);
      await reloaded.account.confirmSignUp('123456');
      expect(reloaded.asked.at(-1)?.body).toEqual({ registration: 'registration-1', code: '123456' });
      expect(awaited.last).toBeNull();
      vi.setSystemTime(15 * 60_000);
      expect(player(answer, null, late).account.mailedCode).toBeNull();
      expect(late.last).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits no longer for a code the server says has ended', async () => {
    const { account } = player(({ path }) =>
      path.endsWith('/register')
        ? { status: 200, body: { registration: 'registration-1' } }
        : { status: 410, body: { error: 'codeEnded' } },
    );
    await account.register({ name: 'Ogar', email: 'ogar@mail.example', password: 'a long password' });
    expect(account.mailedCode).toEqual({ for: 'signUp', name: 'Ogar', email: 'ogar@mail.example' });
    await account.confirmSignUp('123456');
    expect(account.mailedCode).toBeNull();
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

describe('the accounts of the server', () => {
  /** A server whose accounts are switched by `on`. */
  function switched() {
    const on = { accounts: true };
    const made = player(({ path }) => {
      if (path === '/v1/auth/features')
        return { status: 200, body: { ...on, google: false, discord: false, email: false, terms: 1 } };
      if (on.accounts) return { status: 200, body: path === '/v1/auth/me' ? { account: OGAR } : undefined };
      return { status: 404, body: { error: 'notOffered' } };
    }, OGAR);
    const ticket = {
      method: 'POST',
      path: '/v1/ranked/tickets',
      answer: NO_ANSWER,
      refusal: RequestError,
    } as const;
    return { ...made, on, askTicket: () => made.client.call(ticket) };
  }

  it.each<[string, (made: ReturnType<typeof switched>) => Promise<unknown>]>([
    ['an account route', ({ account }) => account.rename('Olaf')],
    ['a route that needs an account', ({ askTicket }) => askTicket()],
  ])('are asked after again on the word of %s', async (_, refused) => {
    const made = switched();
    const { account, on } = made;
    const changed = vi.fn();
    await account.features();
    await account.signedIn();
    account.subscribe(changed);
    on.accounts = false;
    await refused(made);
    await vi.waitFor(() => expect(account.offered).toBe(false));
    expect(changed).toHaveBeenCalled();
    await expect(account.signedIn()).resolves.toEqual({ ok: true, value: null });
  });

  it('find the player still signed in when they are back', async () => {
    const { account, on, askTicket, remembered } = switched();
    await account.features();
    await account.signedIn();
    on.accounts = false;
    await askTicket();
    await account.features(true);
    expect(account.current).toBeUndefined();
    expect(remembered.last).toEqual(OGAR);
    on.accounts = true;
    await account.features(true);
    await expect(account.signedIn()).resolves.toEqual({ ok: true, value: OGAR });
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
