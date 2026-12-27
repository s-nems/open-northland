import { AuthFeatures, RegistrationAnswer, SignedInAnswer } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Mail } from '../../src/mail/mailer.js';
import {
  type Answer,
  type AuthServer,
  bearer,
  codeOf,
  cookieOf,
  PASSWORD,
  startAuthServer,
  wrong,
} from '../support/auth-fixture.js';

const MINUTE = 60_000;
const ADDRESS = 'snems@mail.example';
const GOOD = { name: 'Snems', email: ADDRESS, password: PASSWORD, terms: 1 };

describe('signing up', () => {
  let server: AuthServer;
  let sending: () => Promise<void>;
  let mailed: Mail[];
  let logged: unknown[];
  beforeEach(async () => {
    sending = async () => undefined;
    mailed = [];
    logged = [];
    server = await startAuthServer({
      mailer: {
        send: async (mail) => {
          await sending();
          mailed.push(mail);
        },
      },
      log: (event, fields) => logged.push([event, fields]),
    });
  });
  afterEach(() => server.close());

  const register = (body: object = {}, headers: Record<string, string> = {}) =>
    server.call('POST', '/v1/auth/register', { ...GOOD, ...body }, headers);
  const begin = async (body: object = {}): Promise<{ registration: string; code: string }> => {
    const { registration } = RegistrationAnswer.parse((await register(body)).body);
    return { registration, code: codeOf(mailed.at(-1)) };
  };
  const confirm = (registration: string, code: string) =>
    server.call('POST', '/v1/auth/register/confirm', { registration, code });
  const count = (): number => server.database.all('SELECT id FROM accounts').length;
  const errorOf = (answer: Answer): unknown => (answer.body as { error?: unknown } | null)?.error;

  it('makes the account and signs it in once the code of the mail comes back', async () => {
    const { terms, email } = AuthFeatures.parse((await server.call('GET', '/v1/auth/features')).body);
    expect(email).toBe(true);
    const asked = await register({ name: ' Snems ', email: ' Snems@Mail.Example ', terms });
    expect(asked.status).toBe(200);
    expect(asked.headers.get('set-cookie')).toBeNull();
    const { registration } = RegistrationAnswer.parse(asked.body);
    expect(mailed).toMatchObject([{ to: ADDRESS }]);
    expect(count()).toBe(0);

    const code = codeOf(mailed[0]);
    expect(await confirm(registration, wrong(code))).toMatchObject({
      status: 403,
      body: { error: 'wrongCode' },
    });
    expect(count()).toBe(0);
    const made = await confirm(registration, code.replace(/^.../, '$& '));
    const { account, token } = SignedInAnswer.parse(made.body);
    expect(account).toMatchObject({
      name: 'Snems',
      email: 's***@mail.example',
      nextEmail: null,
      logins: ['password'],
    });
    expect(token).toBeUndefined();
    expect((await server.call('GET', '/v1/auth/me', undefined, cookieOf(made))).status).toBe(200);
    expect(errorOf(await confirm(registration, code))).toBe('codeEnded');
    const signedIn = await server.call('POST', '/v1/auth/login', { login: ADDRESS, password: PASSWORD });
    expect(signedIn.status).toBe(200);
  });

  it('gives the desktop app a token, as it asked for at the beginning', async () => {
    const { registration, code } = await begin({ transport: 'token' });
    const made = await confirm(registration, code);
    expect(made.headers.get('set-cookie')).toBeNull();
    const { token = '' } = SignedInAnswer.parse(made.body);
    expect((await server.call('GET', '/v1/auth/me', undefined, bearer(token))).status).toBe(200);
  });

  it('refuses names, addresses, passwords and terms by code, before any mail', async () => {
    await server.register('Snems');
    const good = { name: 'Olaf' };
    const cases = [
      [{ name: 'ab' }, 400, { error: 'nameInvalid', reason: 'short' }],
      [{ name: 'Аnna' }, 400, { error: 'nameInvalid', reason: 'mixedScripts' }],
      [{ name: 'Adm1n' }, 409, { error: 'nameReserved' }],
      [{ name: 'SNERNS' }, 409, { error: 'nameTaken' }],
      [{ ...good, email: 'olaf@localhost' }, 400, { error: 'emailInvalid' }],
      [{ ...good, password: 'password' }, 400, { error: 'passwordInvalid', reason: 'common' }],
      [{ ...good, terms: 0 }, 400, { error: 'termsRequired' }],
      [{ ...good, terms: undefined }, 400, { error: 'termsRequired' }],
    ] as const;
    for (const [body, status, error] of cases) {
      expect(await register(body)).toMatchObject({ status, body: error });
    }
    expect(mailed).toEqual([]);
  });

  it('holds no name meanwhile, and looks again who has the name and the address', async () => {
    const first = await begin();
    const sameName = await begin({ email: 'other@mail.example' });
    const sameAddress = await begin({ name: 'Olaf' });
    expect((await confirm(sameAddress.registration, sameAddress.code)).status).toBe(200);
    expect(await confirm(first.registration, first.code)).toMatchObject({
      status: 409,
      body: { error: 'emailTaken' },
    });
    expect((await confirm(sameName.registration, sameName.code)).status).toBe(200);
    expect(server.database.all('SELECT name FROM accounts ORDER BY name')).toEqual([
      { name: 'Olaf' },
      { name: 'Snems' },
    ]);
    const late = await begin({ name: 'Anna', email: 'anna@mail.example' });
    await server.register('Anna');
    expect(errorOf(await confirm(late.registration, late.code))).toBe('nameTaken');
    // A refused sign-up leaves nothing behind.
    expect(count()).toBe(3);
    expect(server.auth.accounts.byEmail('anna@mail.example')).toBeNull();
  });

  it('makes one account of one code sent twice at once', async () => {
    const { registration, code } = await begin();
    const answers = await Promise.all([confirm(registration, code), confirm(registration, code)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 410]);
  });

  it('needs a code that is fresh and not guessed at', async () => {
    const old = await begin();
    server.pass(15 * MINUTE);
    expect(errorOf(await confirm(old.registration, old.code))).toBe('codeEnded');
    const guessed = await begin();
    for (let n = 0; n < 5; n++) {
      expect(errorOf(await confirm(guessed.registration, wrong(guessed.code)))).toBe('wrongCode');
    }
    expect(errorOf(await confirm(guessed.registration, guessed.code))).toBe('codeEnded');
    expect(count()).toBe(0);
  });

  it('says at once that an address has an account, a few times to one client and without a mail', async () => {
    const { id } = await server.register('Owner');
    server.auth.emails.confirm(id, { address: ADDRESS, language: 'eng' });
    expect(await register()).toMatchObject({ status: 409, body: { error: 'emailTaken' } });
    let asked = 0;
    while ((await register({ email: ADDRESS })).status === 409) asked += 1;
    expect(asked).toBeLessThan(20);
    expect(mailed).toEqual([]);
  });

  it('mails everybody who comes on one day, while one client gets only so many', async () => {
    const signUp = (n: number, client: string) =>
      register({ name: `Player ${n}`, email: `n${n}@mail.example` }, { 'x-forwarded-for': client });
    const PLAYERS = 150;
    for (let n = 0; n < PLAYERS; n++) {
      expect((await signUp(n, `198.51.100.${n}`)).status).toBe(200);
    }
    let ofOne = 0;
    while ((await signUp(PLAYERS + ofOne, '203.0.113.1')).status === 200) ofOne += 1;
    expect(ofOne).toBe(10);
  });

  it('never mails the name a stranger typed', async () => {
    await begin();
    expect(mailed.map(({ text, html }) => (text + html).includes('Snems'))).toEqual([false]);
  });

  it('says that a mail did not go out', async () => {
    sending = async () => {
      throw new Error('mail.example answered 500');
    };
    const from = (n: number) => register({}, { 'x-forwarded-for': `198.51.100.${n}` });
    expect(await from(0)).toMatchObject({ status: 503, body: { error: 'mailNotSent' } });
    // One client may not go on for ever, since each asking had a password hashed.
    let asked = 0;
    while ((await from(1)).status === 503) asked += 1;
    expect(asked).toBe(10);
    // None of it uses up what may be sent to the address.
    sending = async () => undefined;
    expect((await from(2)).status).toBe(200);
  });

  it('sends an address no more mails for being asked by many', async () => {
    for (let n = 0; n < 20; n++) await register({}, { 'x-forwarded-for': `198.51.100.${n}` });
    expect(mailed).toHaveLength(3);
    expect((await register({ email: 'snems+1@mail.example' })).status).toBe(200);
  });

  it('says how long to wait after a few mails, not the longest of all waits', async () => {
    let answer = await register();
    while (answer.status === 200) answer = await register();
    expect(mailed.length).toBeLessThan(6);
    const { retryAfterSeconds } = answer.body as { retryAfterSeconds: number };
    expect(retryAfterSeconds * 1000).toBeLessThan(30 * MINUTE);
    server.pass(retryAfterSeconds * 1000);
    expect((await register()).status).toBe(200);
  });

  it('is offered only where mail can be sent, while signing in goes on', async () => {
    const mute = await startAuthServer({ mailer: null });
    try {
      await mute.register('Snems');
      expect((await mute.call('GET', '/v1/auth/features')).body).toMatchObject({ email: false });
      expect(await mute.call('POST', '/v1/auth/register', { ...GOOD, name: 'Olaf' })).toMatchObject({
        status: 404,
        body: { error: 'notOffered' },
      });
      const login = await mute.call('POST', '/v1/auth/login', { login: 'Snems', password: PASSWORD });
      expect(login.status).toBe(200);
    } finally {
      await mute.close();
    }
  });
});
