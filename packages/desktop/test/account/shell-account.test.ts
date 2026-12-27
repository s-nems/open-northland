import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ShellSession } from '../../src/account/session-file.js';
import { createShellAccount } from '../../src/account/shell-account.js';

const SERVER = 'https://api.example.org';
const ACCOUNT = {
  id: '0123456789abcdef',
  name: 'Ogar',
  createdAt: '2026-01-01T00:00:00.000Z',
  email: null,
  nextEmail: null,
  logins: ['google'],
};

interface Asked {
  readonly url: string;
  readonly token: string | null;
  readonly body: Record<string, unknown>;
}

/** A shell whose server answers by `answers`, `[status, body]` by path. */
function shell(answers: (asked: Asked) => readonly [number, unknown?], stored: ShellSession | null = null) {
  const asked: Asked[] = [];
  let kept = stored;
  let open = (_url: string): void => undefined;
  const opened = new Promise<string>((resolve) => {
    open = resolve;
  });
  const showGame = vi.fn();
  const account = createShellAccount({
    servers: [SERVER, 'https://near.example.org'],
    file: {
      read: async () => kept,
      async write(session) {
        kept = session;
      },
    },
    async fetch(url, init) {
      const authorization = new Headers(init.headers).get('authorization');
      const request = {
        url,
        token: authorization?.replace('Bearer ', '') ?? null,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : {},
      };
      asked.push(request);
      const [status, body] = answers(request);
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    },
    openBrowser: async (url) => open(url),
    showGame,
    landing: (landing) => landing,
    report: () => undefined,
  });
  return { account, asked, opened, showGame, stored: () => kept };
}

const get = (path: string) => ({ method: 'GET', path }) as const;
const post = (path: string, body: unknown = {}) => ({ method: 'POST', path, body }) as const;

describe('the session of the desktop app', () => {
  it('keeps the token from the page, stores it and sends it along', async () => {
    const { account, asked, stored } = shell(({ url }) =>
      url.endsWith('/login') ? [200, { account: ACCOUNT, token: 'new-token' }] : [200, { account: ACCOUNT }],
    );
    const signedIn = await account.request(SERVER, post('/v1/auth/login', { login: 'Ogar', password: 'x' }));
    expect(signedIn).toEqual({ status: 200, body: { account: ACCOUNT } });
    expect(stored()).toEqual({ server: SERVER, token: 'new-token' });
    await account.request('https://near.example.org', get('/v1/auth/me'));
    expect(asked.map(({ token }) => token)).toEqual([null, 'new-token']);
  });

  it('sends nothing to a server it was not set up with, nor the token of another one', async () => {
    const other = { server: 'https://elsewhere.example', token: 'old-token' };
    const { account, asked } = shell(() => [401, { error: 'signedOut' }], other);
    await expect(account.request('https://elsewhere.example', get('/v1/auth/me'))).resolves.toBeNull();
    expect(asked).toEqual([]);
    await account.request(SERVER, get('/v1/auth/me'));
    expect(asked.map(({ token }) => token)).toEqual([null]);
  });

  it('forgets the token once the server says the session is over, and after signing out', async () => {
    const session = { server: SERVER, token: 'token' };
    const ended = shell(() => [401, { error: 'signedOut' }], session);
    await ended.account.request(SERVER, get('/v1/auth/me'));
    expect(ended.stored()).toBeNull();
    const left = shell(() => [204], session);
    await expect(left.account.request(SERVER, post('/v1/auth/logout'))).resolves.toEqual({ status: 204 });
    expect(left.stored()).toBeNull();
  });

  it('keeps the token while the accounts of the server are switched off', async () => {
    const session = { server: SERVER, token: 'token' };
    const off = shell(() => [404, { error: 'notOffered' }], session);
    for (const path of ['/v1/ranked/tickets', '/v1/auth/logout']) {
      const answer = { status: 404, body: { error: 'notOffered' } };
      await expect(off.account.request(SERVER, post(path))).resolves.toEqual(answer);
    }
    expect(off.stored()).toEqual(session);
  });
});

describe('signing in through the browser', () => {
  const SIGN_IN_PAGE = 'https://service.example/sign-in?state=own';
  /** A server that knows the code `right` for whoever began. */
  const outside = (state: Record<string, unknown>) =>
    shell(({ url, body }) => {
      if (url.endsWith('/begin')) return [200, { url: SIGN_IN_PAGE, attempt: 'attempt-1' }];
      if (url.endsWith('/complete')) return [200, { account: ACCOUNT, token: 'made' }];
      return [200, body.code === 'right' ? state : { state: 'pending' }];
    });
  const knock = async (port: unknown, query: string, state = 'own'): Promise<string> =>
    (await fetch(`http://127.0.0.1:${port}/?${query}&state=${state}`)).text();

  it('waits at its port until the browser brings the code of this very sign-in', async () => {
    const { account, asked, opened, showGame, stored } = outside({
      state: 'done',
      account: ACCOUNT,
      token: 'from-google',
    });
    const signedIn = account.signInOutside(SERVER, 'google', null);
    await expect(opened).resolves.toBe(SIGN_IN_PAGE);
    const { redirectPort, challenge } = asked[0]?.body ?? {};
    await expect(knock(redirectPort, 'code=guessed')).resolves.toBe('failed');
    expect(showGame).not.toHaveBeenCalled();
    await expect(knock(redirectPort, 'code=right')).resolves.toBe('done');
    await expect(signedIn).resolves.toEqual({ status: 200, body: { state: 'done', account: ACCOUNT } });
    expect(showGame).toHaveBeenCalledOnce();
    expect(stored()?.token).toBe('from-google');
    const verifier = String(asked.at(-1)?.body.verifier);
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(challenge);
  });

  it('asks the server nothing for a browser that comes back from another sign-in', async () => {
    const { account, asked, opened } = outside({ state: 'done', account: ACCOUNT, token: 'from-google' });
    const signedIn = account.signInOutside(SERVER, 'google', null);
    await opened;
    const port = asked[0]?.body.redirectPort;
    for (const query of ['error=signInCancelled', 'code=right']) {
      await expect(knock(port, query, 'another')).resolves.toBe('failed');
    }
    expect(asked).toHaveLength(1);
    await knock(port, 'code=right');
    await expect(signedIn).resolves.toMatchObject({ status: 200 });
  });

  it('keeps the browser waiting while a busy server says nothing of its code', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let busy = true;
      const done = { state: 'done', account: ACCOUNT, token: 'from-google' };
      const { account, asked, opened, showGame, stored } = shell(({ url }) => {
        if (url.endsWith('/begin')) return [200, { url: SIGN_IN_PAGE, attempt: 'attempt-1' }];
        return busy ? [503, { error: 'busy', retryAfterSeconds: 1 }] : [200, done];
      });
      const signedIn = account.signInOutside(SERVER, 'google', null);
      await opened;
      const page = knock(asked[0]?.body.redirectPort, 'code=right');
      await vi.waitFor(() => expect(asked).toHaveLength(2));
      expect(showGame).not.toHaveBeenCalled();
      busy = false;
      await vi.advanceTimersByTimeAsync(1000);
      await expect(page).resolves.toBe('done');
      await expect(signedIn).resolves.toEqual({ status: 200, body: { state: 'done', account: ACCOUNT } });
      expect(stored()?.token).toBe('from-google');
    } finally {
      vi.useRealTimers();
    }
  });

  it('makes the account of a first sign-in under the name the page sends', async () => {
    const { account, asked, opened, stored } = outside({ state: 'needsName' });
    const back = account.signInOutside(SERVER, 'google', null);
    await opened;
    await knock(asked[0]?.body.redirectPort, 'code=right');
    await expect(back).resolves.toEqual({ status: 200, body: { state: 'needsName' } });
    const made = await account.completeOutside('Ogar', 1);
    expect(made).toEqual({ status: 200, body: { account: ACCOUNT } });
    expect(asked.at(-1)?.body).toMatchObject({ attempt: 'attempt-1', name: 'Ogar', terms: 1 });
    expect(stored()?.token).toBe('made');
  });

  it('stops waiting when the player cancels', async () => {
    const { account, opened, stored } = outside({ state: 'done', account: ACCOUNT, token: 'late' });
    const back = account.signInOutside(SERVER, 'google', null);
    await opened;
    await account.cancelOutside();
    await expect(back).resolves.toEqual({ status: 410, body: { error: 'attemptEnded' } });
    expect(stored()).toBeNull();
  });
});
