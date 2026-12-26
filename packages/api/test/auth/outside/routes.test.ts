import { createHash } from 'node:crypto';
import { OAuthAttemptAnswer, OAuthBegunAnswer, SignedInAnswer } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type Answer,
  type AuthServer,
  bearer,
  PASSWORD,
  startAuthServer,
} from '../../support/auth-fixture.js';
import { challengeOf, OutsideServices, type Person } from '../../support/outside-services.js';

const MINUTE = 60_000;
const ANNA: Person = { id: '1001', name: 'Anna K', email: 'anna@mail.example' };
const OLAF: Person = { id: '1002', name: 'Olaf' };
const VERIFIER = 'v'.repeat(43);
const APP = { transport: 'token', redirectPort: 50_123, challenge: challengeOf(VERIFIER) };

/** A browser: it keeps the cookies it is given and sends them back. */
class Browser {
  private readonly cookies = new Map<string, string>();
  constructor(private readonly server: AuthServer) {}

  async post(path: string, body: unknown = {}): Promise<Answer> {
    return this.keep(await this.server.call('POST', `/v1/auth/${path}`, body, this.held()));
  }

  /** Opens an address of the server, as following a link does: without an origin. */
  async open(path: string, language = 'en'): Promise<{ status: number; html: string; headers: Headers }> {
    const response = await fetch(`${this.server.url}${path}`, {
      headers: { ...this.held(), 'accept-language': language },
      redirect: 'manual',
    });
    return { status: response.status, html: await response.text(), headers: response.headers };
  }

  /** The name of the account the browser is signed in to. */
  async name(): Promise<string | null> {
    const me = await this.server.call('GET', '/v1/auth/me', undefined, this.held());
    return me.status === 200 ? SignedInAnswer.parse(me.body).account.name : null;
  }

  private held(): Record<string, string> {
    const cookies = [...this.cookies].map(([name, value]) => `${name}=${value}`);
    return cookies.length === 0 ? {} : { cookie: cookies.join('; ') };
  }

  private keep(answer: Answer): Answer {
    for (const cookie of answer.headers.getSetCookie()) {
      const [name = '', value = ''] = cookie.split(';', 1)[0]?.split('=') ?? [];
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return answer;
  }
}

describe('signing in through another service', () => {
  const servers: AuthServer[] = [];
  let services: OutsideServices;
  let server: AuthServer;
  let browser: Browser;
  const start = async (...options: Parameters<typeof startAuthServer>): Promise<AuthServer> => {
    const started = await startAuthServer(...options);
    servers.push(started);
    return started;
  };
  beforeEach(async () => {
    services = new OutsideServices();
    server = await start({ providers: services.providers() });
    browser = new Browser(server);
  });
  afterEach(async () => {
    for (const started of servers.splice(0)) await started.close();
  });

  const begin = async (from: Browser, service = 'google', body: object = {}) =>
    OAuthBegunAnswer.parse((await from.post(`oauth/${service}/begin`, body)).body);
  const ask = (from: Browser, body: object) => from.post('oauth/attempt', body);
  const stateOf = (answer: Answer) => OAuthAttemptAnswer.parse(answer.body);
  /** The whole way through a popup, up to what the game hears. */
  const through = async (from: Browser, person: Person | null, service = 'google', body: object = {}) => {
    const { url, attempt } = await begin(from, service, body);
    const page = await from.open(services.signIn(url, person));
    return { attempt, page, answer: await ask(from, { attempt }) };
  };
  const join = async (from: Browser, person: Person, name: string, service = 'google') => {
    const { attempt } = await through(from, person, service);
    return from.post('oauth/complete', { attempt, name, terms: 1 });
  };
  const count = (table: string): number => server.database.all(`SELECT 1 AS one FROM ${table}`).length;

  it('makes an account at the first sign-in, after a name and the terms, and knows the person later', async () => {
    for (const [service, person] of [
      ['google', ANNA],
      ['discord', OLAF],
    ] as const) {
      const first = new Browser(server);
      const { url, attempt } = await begin(first, service);
      expect(stateOf(await ask(first, { attempt }))).toEqual({ state: 'pending' });
      expect((await first.open(services.signIn(url, person))).status).toBe(200);
      expect(stateOf(await ask(first, { attempt })).state).toBe('needsName');
      expect(await first.name()).toBeNull();

      const name = `Player ${service}`;
      const refused = [
        [{ attempt, name, terms: 0 }, { error: 'termsRequired' }],
        [{ attempt, name: 'admin', terms: 1 }, { error: 'nameReserved' }],
      ] as const;
      for (const [body, error] of refused) {
        expect((await first.post('oauth/complete', body)).body).toEqual(error);
      }
      const { account } = SignedInAnswer.parse(
        (await first.post('oauth/complete', { attempt, name, terms: 1 })).body,
      );
      expect(account).toMatchObject({ name, logins: [service] });
      expect(await first.name()).toBe(name);

      const later = new Browser(server);
      const again = await through(later, person, service);
      expect(stateOf(again.answer)).toMatchObject({ state: 'done', account: { id: account.id } });
      expect(await later.name()).toBe(name);
    }
  });

  it('stores the id of the person and nothing else the service says', async () => {
    await join(browser, ANNA, 'Snems');
    const [login] = server.database.all('SELECT provider, subject FROM outside_logins');
    expect(login).toEqual({ provider: 'google', subject: ANNA.id });
    const tables = server.database.all<{ name: string }>(
      "SELECT name FROM sqlite_schema WHERE type = 'table'",
    );
    const rows = tables.flatMap(({ name }) => server.database.all(`SELECT * FROM ${name}`));
    expect(JSON.stringify(rows)).not.toMatch(/Anna|mail\.example/);
  });

  it('offers the person their name there when it is free here', async () => {
    const suggested = async (person: Person) =>
      stateOf((await through(new Browser(server), person, 'discord')).answer);
    expect(await suggested(ANNA)).toEqual({ state: 'needsName', suggestedName: 'Anna K' });
    await server.register('Olaf');
    expect(await suggested(OLAF)).toEqual({ state: 'needsName', suggestedName: 'somebody' });
  });

  it('ends on a page that says in the language of the browser to go back, and leaks nothing', async () => {
    const { url, attempt } = await begin(browser);
    const back = services.signIn(url, ANNA);
    const page = await browser.open(back, 'xx, pl-PL;q=0.9, en;q=0.8');
    expect(page.html).toContain('<html lang="pl">');
    expect(page.html).toContain('wrócić do gry');
    expect(page.html).not.toMatch(/https?:|src=|href=/);
    const policy = page.headers.get('content-security-policy');
    expect(policy).toMatch(/^default-src 'none'; .*frame-ancestors 'none'/);
    for (const tag of ['style', 'script']) {
      const source = new RegExp(`<${tag}>(.+)</${tag}>`).exec(page.html)?.[1] ?? '';
      expect(policy).toContain(`${tag}-src 'sha256-${createHash('sha256').update(source).digest('base64')}'`);
    }
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');
    expect(page.headers.get('cache-control')).toBe('no-store');
    // Loaded again, or with a state nobody began, it asks no service and changes nothing.
    services.asked.length = 0;
    expect((await browser.open(back)).status).toBe(200);
    const languages = { 'zh-TW': 'zh-Hant', 'zh-CN': 'zh-Hans', '': 'en' };
    for (const [language, tag] of Object.entries(languages)) {
      const stale = await browser.open('/v1/auth/oauth/google/callback?state=x&code=y', language);
      expect(stale.html).toContain(`<html lang="${tag}">`);
    }
    expect(services.asked).toEqual([]);
    expect(stateOf(await ask(browser, { attempt })).state).toBe('needsName');
  });

  it('signs nobody in who sent the link of their own sign-in to somebody else', async () => {
    const attacker = new Browser(server);
    for (const visited of [false, true]) {
      const { url, attempt } = await begin(attacker);
      const victim = new Browser(server);
      if (visited) await begin(victim);
      const page = await victim.open(services.signIn(url, ANNA));
      expect(page.html).toContain('did not work');
      expect(await ask(attacker, { attempt })).toMatchObject({
        status: 410,
        body: { error: 'attemptEnded' },
      });
      expect(await victim.name()).toBeNull();
    }
    // Nor does the server learn who the victim is.
    expect(services.asked).toEqual([]);
  });

  it('gives an attempt to nobody but the browser that began it', async () => {
    const { attempt } = await through(browser, ANNA);
    const thief = new Browser(server);
    await begin(thief);
    expect((await ask(thief, { attempt })).body).toEqual({ error: 'attemptEnded' });
    const complete = { attempt, name: 'Thief', terms: 1 };
    expect((await thief.post('oauth/complete', complete)).body).toEqual({ error: 'attemptEnded' });
    expect(stateOf(await ask(browser, { attempt })).state).toBe('needsName');
  });

  describe('from the desktop app', () => {
    /** The app has no cookies; the system browser has none of the app's. */
    let app: Browser;
    beforeEach(() => {
      app = new Browser(server);
    });
    /** Signs the person in in the system browser and returns where it is sent then. */
    const inSystemBrowser = async (url: string, person: Person | null): Promise<URL> => {
      const answer = await new Browser(server).open(services.signIn(url, person));
      expect(answer.status).toBe(302);
      return new URL(answer.headers.get('location') ?? '');
    };

    it('hands a session to the app that brings the code from its own port, never through a link', async () => {
      const { url, attempt } = await begin(app, 'google', APP);
      const back = await inSystemBrowser(url, ANNA);
      expect(back.origin).toBe('http://127.0.0.1:50123');
      // By it a page tells its own window from another's.
      expect(back.searchParams.get('state')).toBe(new URL(url).searchParams.get('state'));
      const code = back.searchParams.get('code');
      const proof = { attempt, verifier: VERIFIER };
      expect(stateOf(await ask(app, { ...proof, code })).state).toBe('needsName');
      const made = await app.post('oauth/complete', { ...proof, name: 'Snems', terms: 1 });
      const { token = '' } = SignedInAnswer.parse(made.body);
      expect(back.href).not.toContain(token);
      expect(made.headers.getSetCookie()).toEqual([]);

      const again = await begin(app, 'google', APP);
      const bringing = await inSystemBrowser(again.url, ANNA);
      const redeem = { attempt: again.attempt, verifier: VERIFIER, code: bringing.searchParams.get('code') };
      const done = stateOf(await ask(app, redeem));
      expect(done).toMatchObject({ state: 'done', account: { name: 'Snems' }, token: expect.any(String) });
      expect((await ask(app, redeem)).body).toEqual({ error: 'attemptEnded' });
    });

    it('tells an app nothing while the code went to another machine', async () => {
      const { url, attempt } = await begin(app, 'google', APP);
      await inSystemBrowser(url, ANNA);
      const proof = { attempt, verifier: VERIFIER };
      expect(stateOf(await ask(app, proof))).toEqual({ state: 'pending' });
      expect(stateOf(await ask(app, { ...proof, code: 'x'.repeat(43) }))).toEqual({ state: 'pending' });
      const complete = await app.post('oauth/complete', { ...proof, name: 'Thief', terms: 1 });
      expect(complete.body).toEqual({ error: 'attemptEnded' });
    });

    it('lets another program that saw the code do nothing with it', async () => {
      const { url, attempt } = await begin(app, 'google', APP);
      const code = (await inSystemBrowser(url, ANNA)).searchParams.get('code');
      for (const verifier of [undefined, 'w'.repeat(43)]) {
        expect((await ask(app, { attempt, code, verifier })).body).toEqual({ error: 'attemptEnded' });
      }
    });

    it('hears at its port that the player refused', async () => {
      const { url, attempt } = await begin(app, 'discord', APP);
      const { state } = Object.fromEntries(new URL(url).searchParams);
      expect((await inSystemBrowser(url, null)).search).toBe(`?error=signInCancelled&state=${state}`);
      const answer = await ask(app, { attempt, verifier: VERIFIER });
      expect(answer.body).toEqual({ error: 'signInCancelled' });
    });

    it('begins only with a port and a challenge, which a web page has not', async () => {
      const wrong = [
        { transport: 'token' },
        { ...APP, challenge: undefined },
        { ...APP, transport: 'cookie' },
        { ...APP, redirectPort: 80 },
        { ...APP, redirectPort: '50123@evil.example' },
      ];
      for (const body of wrong) expect((await app.post('oauth/google/begin', body)).status).toBe(400);
    });
  });

  it('ends an attempt that was refused, failed, came back to the wrong service or took too long', async () => {
    const refused = await through(browser, null);
    expect(refused.page.html).toContain('did not sign in');
    expect(refused.answer.body).toEqual({ error: 'signInCancelled' });
    expect((await ask(browser, { attempt: refused.attempt })).body).toEqual({ error: 'attemptEnded' });

    services.broken = () => new Response('{"error":"server_error"}', { status: 500 });
    const failed = await through(browser, ANNA);
    expect(failed.page.html).toContain('did not work');
    expect(failed.answer).toMatchObject({ status: 503, body: { error: 'providerFailed' } });
    services.broken = null;

    const crossed = await begin(browser);
    await browser.open(services.signIn(crossed.url, ANNA).replace('google', 'discord'));
    expect((await ask(browser, { attempt: crossed.attempt })).body).toEqual({ error: 'attemptEnded' });

    const slow = await begin(browser);
    server.pass(10 * MINUTE);
    expect((await browser.open(services.signIn(slow.url, ANNA))).html).toContain('did not work');
    expect((await ask(browser, { attempt: slow.attempt })).body).toEqual({ error: 'attemptEnded' });
    expect(count('accounts')).toBe(0);
  });

  it('lets a page ask every other second without spending what the player may write', async () => {
    const { attempt } = await begin(browser);
    for (let n = 0; n < 300; n++) await ask(browser, { attempt });
    expect((await ask(browser, { attempt })).status).toBe(200);
    expect((await browser.post('logout')).status).toBe(204);
  });

  it('never joins accounts because an address is the same', async () => {
    const { id } = await server.register('Anna');
    server.auth.emails.confirm(id, { address: ANNA.email ?? '', language: 'eng' });
    expect(stateOf((await through(browser, ANNA)).answer).state).toBe('needsName');
  });

  it('gives one person one account when two sign-ins finish at once', async () => {
    const other = new Browser(server);
    const [mine, theirs] = [await through(browser, ANNA), await through(other, ANNA)];
    const first = { attempt: mine.attempt, name: 'Player One', terms: 1 };
    expect((await browser.post('oauth/complete', first)).status).toBe(200);
    const second = await other.post('oauth/complete', {
      attempt: theirs.attempt,
      name: 'Player Two',
      terms: 1,
    });
    expect(second.body).toEqual({ error: 'loginTaken' });
    expect(count('accounts')).toBe(1);
    expect(stateOf(await ask(other, { attempt: theirs.attempt })).state).toBe('done');
  });

  it('offers only the services it is registered with', async () => {
    const plain = await start();
    const features = { google: false, discord: false };
    expect((await plain.call('GET', '/v1/auth/features')).body).toMatchObject(features);
    const refused = { status: 404, body: { error: 'notOffered' } };
    expect(await new Browser(plain).post('oauth/google/begin')).toMatchObject(refused);
    const one = await start({ providers: services.providers('discord') });
    expect((await one.call('GET', '/v1/auth/features')).body).toMatchObject({ ...features, discord: true });
    expect(await new Browser(one).post('oauth/google/begin')).toMatchObject(refused);
  });

  describe('for an account that is signed in', () => {
    const link = { link: true, password: PASSWORD };
    beforeEach(async () => {
      await server.register('Snems');
      await browser.post('login', { login: 'Snems', password: PASSWORD });
    });

    it('adds the login once its owner gave the password again', async () => {
      expect((await new Browser(server).post('oauth/google/begin', link)).body).toEqual({
        error: 'signedOut',
      });
      expect((await browser.post('oauth/google/begin', { link: true })).body).toEqual({
        error: 'wrongPassword',
      });
      const { answer } = await through(browser, ANNA, 'google', link);
      expect(stateOf(answer)).toMatchObject({ state: 'done', account: { logins: ['password', 'google'] } });
      expect(stateOf(answer)).not.toHaveProperty('token');
      expect((await browser.post('oauth/google/begin', link)).body).toEqual({ error: 'loginExists' });
      const elsewhere = new Browser(server);
      await through(elsewhere, ANNA);
      expect(await elsewhere.name()).toBe('Snems');
    });

    it('adds no login of another account, and none after the session ended', async () => {
      await join(new Browser(server), ANNA, 'Another');
      const taken = await through(browser, ANNA, 'google', link);
      expect(taken.answer).toMatchObject({ status: 409, body: { error: 'loginTaken' } });
      const { url, attempt } = await begin(browser, 'google', link);
      await browser.open(services.signIn(url, OLAF));
      await browser.post('logout');
      expect((await ask(browser, { attempt })).body).toEqual({ error: 'signedOut' });
      expect(count('outside_logins')).toBe(1);
    });

    it('removes a login with the sessions it opened, but never the last way in', async () => {
      await through(browser, ANNA, 'google', link);
      const elsewhere = new Browser(server);
      await through(elsewhere, ANNA);
      expect((await browser.post('oauth/google/remove')).body).toEqual({ error: 'wrongPassword' });
      const removed = await browser.post('oauth/google/remove', { password: PASSWORD });
      expect(removed.body).toMatchObject({ account: { logins: ['password'] } });
      expect([await browser.name(), await elsewhere.name()]).toEqual(['Snems', null]);
      const absent = await browser.post('oauth/google/remove', { password: PASSWORD });
      expect(absent.status).toBe(404);

      const outsider = new Browser(server);
      await join(outsider, OLAF, 'Outsider');
      const last = { status: 409, body: { error: 'lastLogin' } };
      expect(await outsider.post('oauth/google/remove')).toMatchObject(last);
      await through(outsider, OLAF, 'discord', { link: true });
      expect((await outsider.post('oauth/google/remove')).status).toBe(200);
      expect(await outsider.post('oauth/discord/remove')).toMatchObject(last);
    });

    it('does not count a login of a service that no longer lets anybody in', async () => {
      const one = await start({ providers: services.providers('google') });
      const { id, token } = await one.register('Snems');
      one.auth.outsideLogins.add(id, 'google', ANNA.id);
      one.auth.outsideLogins.add(id, 'discord', ANNA.id);
      one.database.run('UPDATE accounts SET password_hash = NULL');
      const remove = await one.call('POST', '/v1/auth/oauth/google/remove', {}, bearer(token));
      expect(remove.body).toEqual({ error: 'lastLogin' });
      expect((await one.call('POST', '/v1/auth/oauth/discord/remove', {}, bearer(token))).status).toBe(200);
    });
  });
});
