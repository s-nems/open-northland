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
  beforeEach(async () => {
    sending = async () => undefined;
    mailed = [];
    server = await startAuthServer({
      mailer: {
        send: async (mail) => {
          await sending();
          mailed.push(mail);
        },
      },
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

  it('answers the same for an address with an account, whose owner alone is told', async () => {
    const { id } = await server.register('Owner');
    server.auth.emails.confirm(id, ADDRESS);
    const seen = new Set<string>();
    for (const [n, email] of [ADDRESS, 'nobody@mail.example'].entries()) {
      const client = { 'x-forwarded-for': `203.0.113.${n}` };
      const kinds: unknown[] = [];
      let registration = '';
      for (let ask = 0; ask < 5; ask++) {
        const answer = await register({ email }, client);
        kinds.push([answer.status, Object.keys(answer.body as object), answer.headers.get('retry-after')]);
        if (answer.status === 200) ({ registration } = RegistrationAnswer.parse(answer.body));
      }
      for (let guess = 0; guess < 6; guess++) kinds.push((await confirm(registration, '')).body);
      seen.add(JSON.stringify(kinds));
    }
    expect([...seen]).toHaveLength(1);
    expect([...seen][0]).toMatch(/200.*429.*wrongCode.*codeEnded/);

    const [told, asked] = [ADDRESS, 'nobody@mail.example'].map((to) => mailed.find((mail) => mail.to === to));
    expect([codeOf(told), told?.text]).toEqual(['', expect.stringContaining('Owner')]);
    // The name is what a stranger chose, so the mail to them does not carry it.
    expect([codeOf(asked), asked?.text]).toEqual([
      expect.stringMatching(/^\d{6}$/),
      expect.not.stringContaining('Snems'),
    ]);
    expect(mailed.filter(({ to }) => to === ADDRESS)).toHaveLength(
      mailed.filter(({ to }) => to === 'nobody@mail.example').length,
    );
  });

  it('says that a mail did not go out, for an address with an account too', async () => {
    const { email } = await server.register('Owner');
    sending = async () => {
      throw new Error('mail.example answered 500');
    };
    for (const to of [email, ADDRESS]) {
      expect(await register({ email: to })).toMatchObject({ status: 503, body: { error: 'mailNotSent' } });
    }
    // Nor does it use up what may be sent to the address.
    for (let n = 0; n < 9; n++) await register();
    sending = async () => undefined;
    expect((await register()).status).toBe(200);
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
