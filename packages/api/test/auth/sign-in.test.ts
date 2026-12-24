import { AuthFeatures, NewCodeAnswer, SignedInAnswer } from '@open-northland/data';
import { afterEach, describe, expect, it } from 'vitest';
import { PasswordHasher } from '../../src/auth/passwords.js';
import {
  type Answer,
  type AuthServer,
  bearer,
  cookieOf,
  PASSWORD,
  startAuthServer,
} from '../support/auth-fixture.js';

const NEW_PASSWORD = 'two oxen, one cart';

describe('signing in', () => {
  const servers: AuthServer[] = [];
  const start = async (...options: Parameters<typeof startAuthServer>): Promise<AuthServer> => {
    const server = await startAuthServer(...options);
    servers.push(server);
    return server;
  };
  afterEach(async () => {
    for (const server of servers.splice(0)) await server.close();
  });
  const login = (server: AuthServer, name: string, password: string, headers?: Record<string, string>) =>
    server.call('POST', '/v1/auth/login', { name, password, transport: 'token' }, headers);
  const nameOf = async (server: AuthServer, headers: Record<string, string>): Promise<string | null> => {
    const me = await server.call('GET', '/v1/auth/me', undefined, headers);
    return me.status === 200 ? SignedInAnswer.parse(me.body).account.name : null;
  };
  const errorOf = (answer: Answer): unknown => (answer.body as { error?: unknown } | null)?.error;

  it('registers an account, keeps it signed in by a cookie and signs it out', async () => {
    const server = await start();
    const { terms } = AuthFeatures.parse((await server.call('GET', '/v1/auth/features')).body);
    const registered = await server.call('POST', '/v1/auth/register', {
      name: ' Snems ',
      password: PASSWORD,
      terms,
    });
    expect(registered.status).toBe(200);
    const { account, token, recoveryCode } = NewCodeAnswer.parse(registered.body);
    expect(account).toMatchObject({ name: 'Snems', email: null, logins: ['password'] });
    expect(recoveryCode).toMatch(/^(?:[0-9A-Z]{5}-){3}[0-9A-Z]{5}$/);
    expect(token).toBeUndefined();

    const cookie = cookieOf(registered);
    expect(await nameOf(server, cookie)).toBe('Snems');
    const out = await server.call('POST', '/v1/auth/logout', undefined, cookie);
    expect(out.status).toBe(204);
    expect(out.headers.get('set-cookie')).toMatch(/Max-Age=0;/);
    expect(await nameOf(server, cookie)).toBeNull();
  });

  it('sets a cookie scripts and other sites cannot reach, bound to the host over TLS', async () => {
    const setCookie = async (server: AuthServer): Promise<string> => {
      const body = { name: 'Snems', password: PASSWORD, terms: 1 };
      return (await server.call('POST', '/v1/auth/register', body)).headers.get('set-cookie') ?? '';
    };
    // Behind a proxy even a loopback `Host` is not the browser's.
    const proxied = await setCookie(await start());
    expect(proxied).toMatch(
      /^__Host-on_session=[\w-]{43}; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax; Secure$/,
    );
    const shared = await setCookie(await start({ cookieDomain: 'game.example' }));
    expect(shared).toMatch(/^__Secure-on_session=.+; Secure; Domain=game\.example$/);
    const local = await setCookie(await start({ trustForwardedFor: false }));
    expect(local).toMatch(/^on_session=.+; HttpOnly; SameSite=Lax$/);
  });

  it('gives the desktop app a token instead, which counts before any cookie', async () => {
    const server = await start();
    const anna = await server.register('Anna');
    const olaf = await server.call('POST', '/v1/auth/register', {
      name: 'Olaf',
      password: PASSWORD,
      terms: 1,
    });
    expect(await nameOf(server, bearer(anna.token))).toBe('Anna');
    expect(await nameOf(server, { ...cookieOf(olaf), ...bearer(anna.token) })).toBe('Anna');
    expect(await nameOf(server, { ...cookieOf(olaf), authorization: 'Bearer nonsense' })).toBeNull();
    const again = await login(server, 'Anna', PASSWORD);
    expect(again.headers.get('set-cookie')).toBeNull();
    expect(SignedInAnswer.parse(again.body).token).toMatch(/^[\w-]{43}$/);
  });

  it('keeps no token or password in the database', async () => {
    const server = await start();
    const { token, recoveryCode } = await server.register('Snems');
    const rows = ['accounts', 'sessions'].flatMap((table) => server.database.all(`SELECT * FROM ${table}`));
    const stored = rows.flatMap((row) =>
      Object.values(row).map((value) =>
        value instanceof Uint8Array ? Buffer.from(value).toString('base64url') : String(value),
      ),
    );
    for (const secret of [token, recoveryCode, PASSWORD]) expect(stored.join('\n')).not.toContain(secret);
  });

  it('refuses names, passwords and terms by code', async () => {
    const server = await start();
    await server.register('Snems');
    const good = { name: 'Olaf', password: PASSWORD, terms: 1 };
    const cases = [
      [{ ...good, name: 'ab' }, 400, { error: 'nameInvalid', reason: 'short' }],
      [{ ...good, name: 'Аnna' }, 400, { error: 'nameInvalid', reason: 'mixedScripts' }],
      [{ ...good, name: 'Adm1n' }, 409, { error: 'nameReserved' }],
      [{ ...good, name: 'SNERNS' }, 409, { error: 'nameTaken' }],
      [{ ...good, password: 'password' }, 400, { error: 'passwordInvalid', reason: 'common' }],
      [{ ...good, terms: 0 }, 400, { error: 'termsRequired' }],
      [{ name: 'Olaf', password: PASSWORD }, 400, { error: 'termsRequired' }],
    ] as const;
    for (const [body, status, error] of cases) {
      expect(await server.call('POST', '/v1/auth/register', body)).toMatchObject({ status, body: error });
    }
  });

  it('gives a name asked for twice at the same time to one account', async () => {
    const server = await start();
    const answers = await Promise.all(
      ['Snems', 'snems', 'SNEMS'].map((name) =>
        server.call('POST', '/v1/auth/register', { name, password: PASSWORD, terms: 1 }),
      ),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
  });

  it('answers an unknown name, a wrong password and an account without one alike', async () => {
    const server = await start();
    await server.register('Snems');
    server.auth.accounts.create({ name: 'Outsider', terms: 1, passwordHash: null, recoveryHash: null });
    const attempts = [
      ['Snems', 'ox and court'],
      ['Nobody', PASSWORD],
      ['Outsider', ''],
      ['?', PASSWORD],
    ] as const;
    for (const [path, extra] of [
      ['/v1/auth/login', {}],
      ['/v1/auth/recover', { code: 'AAAAA-AAAAA-AAAAA-AAAAA' }],
    ] as const) {
      const seen = new Set<string>();
      for (const [name, password] of attempts) {
        const body = { name, password: path.endsWith('recover') ? NEW_PASSWORD : password, ...extra };
        const answer = await server.call('POST', path, body);
        const { date: _, ...headers } = Object.fromEntries(answer.headers);
        seen.add(JSON.stringify([answer.status, answer.body, headers]));
      }
      expect([...seen]).toHaveLength(1);
      expect([...seen][0]).toMatch(/^\[401,\{"error":"wrong/);
    }
  });

  it('hashes for an unknown name too: a server busy with passwords turns it away the same', async () => {
    const held: (() => void)[] = [];
    let holding = true;
    const hasher = new PasswordHasher({
      cost: { N: 16, r: 1, p: 1 },
      scrypt: (_password, _salt, length, _options, done) => {
        const finish = () => done(null, Buffer.alloc(length));
        if (holding) held.push(finish);
        else finish();
      },
    });
    const server = await start({ hasher });
    const attempts = Array.from({ length: 19 }, (_, n) => login(server, `Nobody ${n}`, PASSWORD));
    const first = await Promise.race(attempts);
    expect(first).toMatchObject({ status: 503, body: { error: 'busy' } });
    expect(Number(first.headers.get('retry-after'))).toBeGreaterThan(0);
    holding = false;
    for (const finish of held) finish();
    const statuses = (await Promise.all(attempts)).map(({ status }) => status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(18);
  });

  it('finds the account by any spelling of its name and never reuses a session it was sent', async () => {
    const server = await start();
    const { token: planted } = await server.register('Snems');
    const answer = await login(server, 'SNEMS', PASSWORD, bearer(planted));
    const { token = '' } = SignedInAnswer.parse(answer.body);
    expect(token).not.toBe(planted);
    expect(await nameOf(server, bearer(token))).toBe('Snems');
    expect(await nameOf(server, bearer(planted))).toBeNull();
  });

  it('hashes a password again at sign-in once the cost has changed', async () => {
    const server = await start();
    const old = await new PasswordHasher({ cost: { N: 8, r: 1, p: 1 } }).hash(PASSWORD);
    server.auth.accounts.create({ name: 'Snems', terms: 1, passwordHash: old, recoveryHash: null });
    expect((await login(server, 'Snems', PASSWORD)).status).toBe(200);
    expect(server.auth.accounts.byName('Snems')?.passwordHash).not.toBe(old);
    expect((await login(server, 'Snems', PASSWORD)).status).toBe(200);
  });

  it('never calls a right password wrong because another sign-in just stored it anew', async () => {
    const server = await start();
    const old = await new PasswordHasher({ cost: { N: 8, r: 1, p: 1 } }).hash(PASSWORD);
    server.auth.accounts.create({ name: 'Snems', terms: 1, passwordHash: old, recoveryHash: null });
    const answers = await Promise.all(Array.from({ length: 6 }, () => login(server, 'Snems', PASSWORD)));
    const statuses = new Set(answers.map(({ status }) => status));
    expect(statuses.has(200)).toBe(true);
    expect(statuses.has(401)).toBe(false);
  });

  it('refuses texts long enough to stall the server while they are normalized', async () => {
    const server = await start();
    const long = `a${'\u0301'.repeat(3000)}${'\u0316'.repeat(3000)}`;
    const good = { name: 'Snems', password: PASSWORD, terms: 1, code: 'x' };
    for (const field of ['name', 'password', 'code'] as const) {
      const answer = await server.call('POST', '/v1/auth/recover', { ...good, [field]: long });
      expect(answer, field).toMatchObject({ status: 400, body: { error: 'badRequest' } });
    }
  });

  it('finishes the answers under way before it stops', async () => {
    const server = await start();
    const { recoveryCode } = await server.register('Snems');
    let begun = (): void => undefined;
    const hashing = new Promise<void>((resolve) => {
      begun = resolve;
    });
    const { hash } = server.auth;
    server.auth.hash = async (password) => {
      begun();
      await new Promise((resolve) => setTimeout(resolve, 20));
      return hash.call(server.auth, password);
    };
    const recovering = server.call('POST', '/v1/auth/recover', {
      name: 'Snems',
      code: recoveryCode,
      password: NEW_PASSWORD,
    });
    await hashing;
    await server.stop();
    expect(NewCodeAnswer.parse((await recovering).body).recoveryCode).not.toBe(recoveryCode);
  });

  it('changes a recovery code for a new password once, ending every session and other way in', async () => {
    const server = await start();
    const { id, token, recoveryCode } = await server.register('Snems');
    server.auth.outsideLogins.add(id, 'google', 'thief');
    server.auth.emails.confirm(id, 'thief@mail.example');
    const recover = (code: string) =>
      server.call('POST', '/v1/auth/recover', {
        name: 'snems',
        code,
        password: NEW_PASSWORD,
        transport: 'token',
      });
    // As somebody types it from paper; two requests at once are still one use.
    const typed = recoveryCode.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o');
    const answers = await Promise.all([recover(typed), recover(typed)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 401]);
    const recovered = NewCodeAnswer.parse(answers.find(({ status }) => status === 200)?.body);
    expect(recovered.recoveryCode).not.toBe(recoveryCode);
    expect(recovered.account).toMatchObject({ logins: ['password'], email: null });
    expect(await nameOf(server, bearer(token))).toBeNull();
    expect(await nameOf(server, bearer(recovered.token ?? ''))).toBe('Snems');
    expect((await login(server, 'Snems', PASSWORD)).status).toBe(401);
    expect((await login(server, 'Snems', NEW_PASSWORD)).status).toBe(200);
    expect((await recover(recovered.recoveryCode)).status).toBe(200);
  });

  it('slows down guessing, whether or not the name exists, without locking its owner out', async () => {
    const server = await start();
    const { recoveryCode } = await server.register('Snems');
    /** Tries wrong passwords, each from `address(n)`, until refused; returns how many were let through. */
    const guess = async (name: string, address: (n: number) => string): Promise<number> => {
      for (let n = 0; ; n++) {
        const answer = await login(server, name, 'ox and court', { 'x-forwarded-for': address(n) });
        if (answer.status === 401) continue;
        expect(answer.status).toBe(429);
        expect(errorOf(answer)).toBe('rateLimited');
        expect(Number(answer.headers.get('retry-after'))).toBeGreaterThan(0);
        return n;
      }
    };
    const strangers = (n: number): string => `198.51.100.${n % 20}`;
    const guesses = await guess('Snems', strangers);
    expect(guesses).toBeGreaterThan(100);
    expect(await guess('Nobody', (n) => `198.51.101.${n % 20}`)).toBe(guesses);

    const owner = { 'x-forwarded-for': '203.0.113.2' };
    for (let n = 0; n < 5; n++) expect((await login(server, 'Snems', PASSWORD, owner)).status).toBe(200);
    // One more client gets a few tries, not thirty.
    expect(await guess('Snems', () => '203.0.113.3')).toBeLessThan(5);
    const body = { name: 'Snems', code: recoveryCode, password: NEW_PASSWORD };
    const recovered = await server.call('POST', '/v1/auth/recover', body, {
      'x-forwarded-for': '203.0.113.3',
    });
    expect(recovered.status).toBe(200);
  });
});
