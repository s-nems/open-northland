import { AccountAnswer, SessionsAnswer, SignedInAnswer } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/passwords.js';
import {
  type AuthServer,
  bearer,
  cookieOf,
  everyRow,
  PASSWORD,
  startAuthServer,
} from '../support/auth-fixture.js';

const DAY = 86_400_000;
const MINUTE = 60_000;
const NEW_PASSWORD = 'two oxen, one cart';

describe('an account of somebody signed in', () => {
  let server: AuthServer;
  let id: string;
  let mine: Record<string, string>;
  beforeEach(async () => {
    server = await startAuthServer();
    const registered = await server.register('Snems');
    id = registered.id;
    mine = bearer(registered.token);
  });
  afterEach(() => server.close());

  const post = (path: string, body: unknown, headers = mine) =>
    server.call('POST', `/v1/auth/${path}`, body, headers);
  const login = async (password: string): Promise<Record<string, string> | null> => {
    const answer = await post('login', { login: 'Snems', password, transport: 'token' }, {});
    return answer.status === 200 ? bearer(SignedInAnswer.parse(answer.body).token ?? '') : null;
  };
  const signedIn = async (headers: Record<string, string> | null): Promise<boolean> =>
    (await server.call('GET', '/v1/auth/me', undefined, headers ?? {})).status === 200;
  const sessions = async (headers = mine) =>
    SessionsAnswer.parse((await server.call('GET', '/v1/auth/sessions', undefined, headers)).body).sessions;

  it('asks a stranger to sign in on every route', async () => {
    const routes = [
      ['GET', 'me'],
      ['GET', 'sessions'],
      ['DELETE', 'sessions/0123456789abcdef'],
      ['POST', 'name', { name: 'Olaf' }],
      ['POST', 'password', { current: PASSWORD, password: NEW_PASSWORD }],
      ['POST', 'delete', { password: PASSWORD }],
    ] as const;
    for (const [method, path, body] of routes) {
      const answer = await server.call(method, `/v1/auth/${path}`, body);
      expect(answer, path).toMatchObject({ status: 401, body: { error: 'signedOut' } });
    }
  });

  it('changes the password and signs everybody else out', async () => {
    const other = await login(PASSWORD);
    expect(await post('password', { current: 'ox and court', password: NEW_PASSWORD })).toMatchObject({
      status: 403,
      body: { error: 'wrongPassword' },
    });
    expect((await post('password', { password: NEW_PASSWORD })).status).toBe(403);
    expect((await post('password', { current: PASSWORD, password: 'snems' })).status).toBe(400);
    expect(await signedIn(other)).toBe(true);
    expect((await post('password', { current: PASSWORD, password: NEW_PASSWORD })).status).toBe(200);
    expect([await signedIn(mine), await signedIn(other)]).toEqual([true, false]);
    expect([await login(PASSWORD), await signedIn(await login(NEW_PASSWORD))]).toEqual([null, true]);
  });

  it('lets a session ended meanwhile change nothing', async () => {
    const [own] = await sessions();
    const { hash } = server.auth;
    server.auth.hash = (password) => {
      server.auth.sessions.end(id, own?.id ?? '');
      return hash.call(server.auth, password);
    };
    expect((await post('password', { current: PASSWORD, password: NEW_PASSWORD })).status).toBe(401);
    expect(await signedIn(await login(PASSWORD))).toBe(true);
  });

  it('counts nothing against a client while the server has too many passwords to hash', async () => {
    const hasher = new PasswordHasher({ cost: { N: 16, r: 1, p: 1 } });
    const loaded = await startAuthServer({ hasher });
    try {
      const { token } = await loaded.register('Snems');
      const signUp = { name: 'Olaf', email: 'olaf@mail.example', password: PASSWORD, terms: 1 };
      const asks = [
        () => loaded.call('POST', '/v1/auth/register', signUp),
        () => loaded.call('POST', '/v1/auth/login', { login: 'Snems', password: PASSWORD }),
        () => loaded.call('POST', '/v1/auth/delete', { password: PASSWORD }, bearer(token)),
      ];
      const full = vi.spyOn(hasher, 'full', 'get').mockReturnValue(true);
      for (const ask of asks) {
        for (let n = 0; n < 70; n++) expect((await ask()).body).toMatchObject({ error: 'busy' });
      }
      full.mockRestore();
      const statuses = [];
      for (const ask of asks) statuses.push((await ask()).status);
      expect(statuses).toEqual([200, 200, 204]);
    } finally {
      await loaded.close();
    }
  });

  it('stops guessing the password with a stolen session', async () => {
    let tries = 0;
    let status = 403;
    while (status === 403) {
      status = (await post('delete', { password: 'ox and court' })).status;
      tries += 1;
    }
    expect(status).toBe(429);
    expect(tries).toBeLessThan(20);
    expect((await post('delete', { password: PASSWORD })).status).toBe(429);
    server.pass(15 * MINUTE);
    expect((await post('delete', { password: PASSWORD })).status).toBe(204);
  });

  it('has only so many passwords hashed for one client, right ones too', async () => {
    const confirm = (client: string) => {
      const headers = { ...mine, 'x-forwarded-for': client };
      return post('email', { email: `${id}@mail.example`, password: PASSWORD }, headers);
    };
    let confirmed = 0;
    while ((await confirm('198.51.100.1')).status === 200) confirmed += 1;
    expect(confirmed).toBe(60);
    expect((await confirm('198.51.100.2')).status).toBe(200);
  });

  it('renames once in 30 days, to a free name, and keeps the old one on record', async () => {
    await server.register('Olaf');
    expect(await post('name', { name: '0laf' })).toMatchObject({ status: 409, body: { error: 'nameTaken' } });
    expect((await post('name', { name: 'admin' })).status).toBe(409);
    // Another spelling of the own name is free to take.
    const renamed = await post('name', { name: 'SNEMS' });
    expect(AccountAnswer.parse(renamed.body).account).toMatchObject({ id, name: 'SNEMS' });
    expect((await post('name', { name: 'SNEMS' })).status).toBe(200);
    server.pass(29 * DAY);
    const early = await post('name', { name: 'Anna' });
    expect(early).toMatchObject({ status: 409, body: { error: 'renameTooSoon' } });
    const { availableAt } = early.body as { availableAt: string };
    expect(Date.parse(availableAt)).toBe(Date.UTC(2030, 0, 31));
    server.pass(DAY);
    expect((await post('name', { name: 'Anna' })).status).toBe(200);
    expect(server.database.all('SELECT account_id AS id, name FROM name_history')).toEqual([
      { id, name: 'Snems' },
      { id, name: 'SNEMS' },
    ]);
  });

  it('keeps a name given up for its former owner for 30 days', async () => {
    const anna = bearer((await server.register('Anna')).token);
    await post('name', { name: 'Olaf' });
    const register = { name: 'SNERNS', email: 'new@mail.example', password: PASSWORD, terms: 1 };
    server.pass(30 * DAY - 1);
    for (const answer of [
      await post('register', register, {}),
      await post('name', { name: 'Snems' }, anna),
    ]) {
      expect(answer).toMatchObject({ status: 409, body: { error: 'nameTaken' } });
    }
    server.pass(1);
    expect((await post('name', { name: 'Snems' })).status).toBe(200);
    expect((await post('register', { ...register, name: 'Olaf' }, {})).status).toBe(409);
    server.pass(30 * DAY);
    expect((await post('register', { ...register, name: 'Olaf' }, {})).status).toBe(200);
  });

  it('lets a rename and a session made under a clock set wrong go on once it is right', async () => {
    const year = 365 * DAY;
    server.pass(year);
    const ahead = await login(PASSWORD);
    expect((await post('name', { name: 'Anna' }, ahead ?? {})).status).toBe(200);
    server.pass(-year);
    expect(await signedIn(ahead)).toBe(true);
    expect((await post('name', { name: 'Olaf' }, ahead ?? {})).status).toBe(200);
    // From here the session lives its usual time, not a year longer.
    server.pass(181 * DAY);
    expect(await signedIn(ahead)).toBe(false);
  });

  it('lists its sessions and ends any of them', async () => {
    server.pass(MINUTE);
    const other = await login(PASSWORD);
    await server.register('Olaf');
    const listed = await sessions();
    expect(listed.map(({ transport, current }) => [transport, current])).toEqual([
      ['token', false],
      ['token', true],
    ]);
    const [otherId, ownId] = listed.map((session) => session.id);
    const olaf = SignedInAnswer.parse(
      (await post('login', { login: 'Olaf', password: PASSWORD, transport: 'token' }, {})).body,
    );
    const end = (session: string | undefined, headers = mine) =>
      server.call('DELETE', `/v1/auth/sessions/${session}`, undefined, headers);
    expect((await end(otherId, bearer(olaf.token ?? ''))).status).toBe(404);
    expect(await signedIn(other)).toBe(true);
    expect((await end(otherId)).status).toBe(204);
    expect((await end(otherId)).status).toBe(404);
    expect([await signedIn(other), await signedIn(mine)]).toEqual([false, true]);
    expect((await end(ownId)).status).toBe(204);
    expect(await signedIn(mine)).toBe(false);
  });

  it('keeps a session for 180 days after its last use and renews the cookie with it', async () => {
    const web = cookieOf(await post('login', { login: 'Snems', password: PASSWORD }, {}));
    server.pass(179 * DAY);
    const me = await server.call('GET', '/v1/auth/me', undefined, web);
    expect(me.headers.get('set-cookie')).toContain(`${web.cookie}; Path=/; Max-Age=15552000`);
    server.pass(179 * DAY);
    expect([await signedIn(web), await signedIn(mine)]).toEqual([true, false]);
    server.pass(180 * DAY);
    const late = await server.call('GET', '/v1/auth/me', undefined, web);
    expect(late.status).toBe(401);
    // The browser may hold a newer cookie by the time this answer arrives.
    expect(late.headers.get('set-cookie')).toBeNull();
  });

  it('ends the sessions unused longest once an account has very many', async () => {
    for (let n = 0; n < 25; n++) {
      server.pass(MINUTE);
      await login(PASSWORD);
    }
    expect((await sessions((await login(PASSWORD)) ?? {})).length).toBeLessThan(25);
    expect(await signedIn(mine)).toBe(false);
    // Under a clock set back the newest one looks oldest and still stays.
    server.pass(-DAY);
    expect(await signedIn(await login(PASSWORD))).toBe(true);
  });

  it('deletes everything but the id, for the password, and frees the name', async () => {
    server.database.run('INSERT INTO outside_logins VALUES (?, ?, ?, ?)', 'google', 'subject', id, 1);
    expect(
      AccountAnswer.parse((await server.call('GET', '/v1/auth/me', undefined, mine)).body).account.logins,
    ).toEqual(['password', 'google']);
    const other = await login(PASSWORD);
    expect(await signedIn(other)).toBe(true);
    await post('name', { name: 'Anna' });
    server.auth.emails.confirm(id, { address: 'anna@mail.example', language: 'eng' });
    expect((await post('delete', {})).status).toBe(403);
    expect((await post('delete', { password: PASSWORD })).status).toBe(204);
    expect([await signedIn(mine), await signedIn(other)]).toEqual([false, false]);
    const { accounts, ...others } = everyRow(server.database);
    const kept = Object.entries(accounts?.[0] ?? {}).filter(([, value]) => value !== null);
    expect(kept).toEqual([
      ['id', id],
      ['deleted_at', Date.UTC(2030, 0, 1)],
    ]);
    expect(JSON.stringify(others)).not.toMatch(new RegExp(`${id}|snems|anna|mail\\.example`, 'i'));
    expect((await server.register('Anna')).id).not.toBe(id);
  });

  it('takes a sign-in just made for the password of an account that has none', async () => {
    const outsider = server.auth.accounts.create({ name: 'Outsider', terms: 1, passwordHash: null });
    server.auth.emails.confirm(outsider?.id ?? '', { address: 'outsider@mail.example', language: 'eng' });
    const token = server.auth.sessions.start(outsider?.id ?? '', 'token');
    server.pass(16 * MINUTE);
    const set = (headers: Record<string, string>) => post('password', { password: NEW_PASSWORD }, headers);
    expect(await set(bearer(token))).toMatchObject({ status: 403, body: { error: 'signInAgain' } });
    const fresh = bearer(server.auth.sessions.start(outsider?.id ?? '', 'token'));
    expect(AccountAnswer.parse((await set(fresh)).body).account.logins).toEqual(['password']);
    // From now on it is the password that counts.
    expect((await post('delete', {}, fresh)).status).toBe(403);
  });
});
