import {
  AccountAnswer,
  EmailResetAnswer,
  LANGUAGES,
  RegistrationAnswer,
  SignedInAnswer,
} from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Auth } from '../../../src/auth/auth.js';
import type { Mail } from '../../../src/mail/mailer.js';
import {
  type AuthServer,
  bearer,
  codeOf,
  PASSWORD,
  startAuthServer,
  wrong,
} from '../../support/auth-fixture.js';

const MINUTE = 60_000;
const DAY = 86_400_000;
/** What the account was made with. */
const FIRST = 'first@mail.example';
const ADDRESS = 'snems@mail.example';
const NEW_PASSWORD = 'two oxen, one cart';

describe('the address of an account', () => {
  let server: AuthServer;
  /** Those with a code. */
  let mails: Mail[];
  /** Those without one. */
  let notices: Mail[];
  let sending: () => Promise<void>;
  let logged: string[];
  let id: string;
  let mine: Record<string, string>;
  beforeEach(async () => {
    mails = [];
    notices = [];
    logged = [];
    sending = async () => undefined;
    server = await startAuthServer({
      mailer: {
        send: async (mail) => {
          await sending();
          (codeOf(mail) === '' ? notices : mails).push(mail);
        },
      },
      log: (event, fields) => logged.push(JSON.stringify([event, fields])),
    });
    const registered = await server.register('Snems', FIRST);
    id = registered.id;
    mine = bearer(registered.token);
  });
  afterEach(() => server.close());

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    server.call('POST', `/v1/auth/${path}`, body, headers);
  const set = (email: string, headers = mine) => post('email', { email, password: PASSWORD }, headers);
  /** The code of the last mail. */
  const code = (): string => codeOf(mails.at(-1));
  const confirm = (typed: string, headers = mine) => post('email/confirm', { code: typed }, headers);
  const have = async (email: string, headers = mine): Promise<void> => {
    await set(email, headers);
    expect((await confirm(code(), headers)).status).toBe(200);
  };
  const askReset = async (email: string, headers: Record<string, string> = {}): Promise<string> => {
    return EmailResetAnswer.parse((await post('email/reset', { email }, headers)).body).reset;
  };
  const reset = (asked: string, typed: string, password = NEW_PASSWORD) =>
    post('email/reset/confirm', { reset: asked, code: typed, password, transport: 'token' });
  const stored = () => server.database.all('SELECT account_id AS id, address FROM account_emails');

  it('changes for the password, once the code sent to the new one comes back', async () => {
    expect((await post('email', { email: ADDRESS }, mine)).body).toEqual({ error: 'wrongPassword' });
    expect((await set('snems@localhost')).body).toEqual({ error: 'emailInvalid' });
    expect(mails).toEqual([]);

    const waiting = await set(' Snems@Mail.Example ');
    expect(waiting.body).toMatchObject({
      account: { email: 'f***@mail.example', nextEmail: 's***@mail.example' },
    });
    expect(mails).toMatchObject([{ to: ADDRESS }]);
    expect(await confirm(wrong(code()))).toMatchObject({ status: 403, body: { error: 'wrongCode' } });
    expect(stored()).toEqual([{ id, address: FIRST }]);
    const confirmed = await confirm(code().replace(/^.../, '$& '));
    expect(confirmed.body).toMatchObject({ account: { email: 's***@mail.example', nextEmail: null } });
    expect(stored()).toEqual([{ id, address: ADDRESS }]);
    expect((await confirm(code())).body).toEqual({ error: 'codeEnded' });
  });

  it('stays when its owner types it again, which takes the wish for another back', async () => {
    await set(ADDRESS);
    const again = AccountAnswer.parse((await set(FIRST)).body).account;
    expect(again).toMatchObject({ email: 'f***@mail.example', nextEmail: null });
    expect(mails).toHaveLength(1);
    expect((await confirm(code())).body).toEqual({ error: 'codeEnded' });
  });

  it('comes before a password on an account that has neither', async () => {
    const outsider = server.auth.accounts.create({ name: 'Outsider', terms: 1, passwordHash: null });
    const theirs = bearer(server.auth.sessions.start(outsider?.id ?? '', 'token'));
    const setPassword = () => post('password', { password: NEW_PASSWORD }, theirs);
    expect(await setPassword()).toMatchObject({ status: 409, body: { error: 'emailNeeded' } });
    await post('email', { email: ADDRESS }, theirs);
    expect((await setPassword()).status).toBe(409);
    await confirm(code(), theirs);
    expect(AccountAnswer.parse((await setPassword()).body).account.logins).toEqual(['password']);
    expect((await post('login', { login: ADDRESS, password: NEW_PASSWORD })).status).toBe(200);
  });

  it('needs a code that is fresh, the latest and not guessed at', async () => {
    await set(ADDRESS);
    const first = code();
    server.pass(15 * MINUTE);
    expect(await confirm(first)).toMatchObject({ status: 410, body: { error: 'codeEnded' } });
    await set(ADDRESS);
    for (let n = 0; n < 5; n++) expect((await confirm(wrong(code()))).body).toEqual({ error: 'wrongCode' });
    expect((await confirm(code())).body).toEqual({ error: 'codeEnded' });
    expect(stored()).toEqual([{ id, address: FIRST }]);
  });

  it('sets a new password by a code, which ends every session, other login and wish for another address', async () => {
    await have(ADDRESS);
    await set('thief@mail.example');
    server.auth.outsideLogins.add(id, 'google', 'thief');
    const asked = await askReset('SNEMS@mail.example');
    expect(mails.at(-1)?.text).toContain('Snems');
    expect((await reset(asked, wrong(code()))).body).toEqual({ error: 'wrongCode' });
    // A password that will not do costs no code.
    expect((await reset(asked, code(), 'password')).body).toMatchObject({ error: 'passwordInvalid' });
    const answers = await Promise.all([reset(asked, code()), reset(asked, code())]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 410]);
    const back = SignedInAnswer.parse(answers.find(({ status }) => status === 200)?.body);
    expect(back.account).toMatchObject({
      id,
      name: 'Snems',
      logins: ['password'],
      email: 's***@mail.example',
      nextEmail: null,
    });
    expect((await server.call('GET', '/v1/auth/me', undefined, mine)).status).toBe(401);
    expect((await post('login', { login: 'Snems', password: PASSWORD })).status).toBe(401);
    expect((await post('login', { login: 'Snems', password: NEW_PASSWORD })).status).toBe(200);
  });

  it('says at once that no account has an address, which counts as a mail asked for', async () => {
    const ask = (n: number) => post('email/reset', { email: `n${n}@mail.example` });
    let asked = 0;
    for (let answer = await ask(0); answer.status !== 429; answer = await ask(asked)) {
      expect(answer).toMatchObject({ status: 404, body: { error: 'emailUnknown' } });
      asked += 1;
    }
    expect(asked).toBe(30);
    expect(mails).toEqual([]);
  });

  it('takes the code only from who asked for that reset', async () => {
    await have(ADDRESS);
    const strangers = await askReset(ADDRESS);
    const toldByOwner = code();
    const owners = await askReset(ADDRESS);
    for (let n = 0; n < 5; n++) await reset(strangers, wrong(toldByOwner));
    expect((await reset(owners, toldByOwner)).body).not.toHaveProperty('account');
    expect((await reset(owners, code())).status).toBe(200);
  });

  it('takes few wrong codes a day from one client, whatever they are for, and any number of right ones', async () => {
    const from = (client: string) => ({ ...mine, 'x-forwarded-for': client });
    const guesser = from('203.0.113.1');
    /** Has a code sent to somebody else and returns what brings it back. */
    const kinds = [
      async (n: number) => {
        await set(`n${n}@mail.example`, from(`198.51.100.${n}`));
        return (typed: string, by: Record<string, string>) => confirm(typed, by);
      },
      async (n: number) => {
        const body = { name: `Player ${n}`, email: `p${n}@mail.example`, password: PASSWORD, terms: 1 };
        const asked = await post('register', body, from(`198.51.100.${n}`));
        const { registration } = RegistrationAnswer.parse(asked.body);
        return (typed: string, by: Record<string, string>) =>
          post('register/confirm', { registration, code: typed }, by);
      },
      async (n: number) => {
        const asked = await askReset(FIRST, from(`198.51.100.${n}`));
        return (typed: string, by: Record<string, string>) =>
          post('email/reset/confirm', { reset: asked, code: typed, password: NEW_PASSWORD }, by);
      },
    ] as const;
    for (let n = 0; n < 25; n++) {
      const bring = await kinds[0](n);
      expect((await bring(code(), guesser)).status).toBe(200);
    }
    server.pass(15 * MINUTE);
    for (let n = 100; n < 120; n++) {
      const bring = await (kinds[n % kinds.length] ?? kinds[0])(n);
      expect((await bring(wrong(code()), guesser)).body).toEqual({ error: 'wrongCode' });
    }
    const bring = await kinds[0](120);
    expect(await bring(code(), guesser)).toMatchObject({ status: 429, body: { error: 'rateLimited' } });
    expect((await bring(code(), from('203.0.113.2'))).status).toBe(200);
  });

  it('counts no code that ended as a wrong one', async () => {
    for (let n = 0; n < 25; n++)
      expect((await reset('ended', '123456')).body).toEqual({ error: 'codeEnded' });
    await have(ADDRESS);
  });

  it('sends no address many mails, and still one to its owner after strangers asked for them', async () => {
    await have(ADDRESS);
    const ask = async (client: string) =>
      (await post('email/reset', { email: ADDRESS }, { 'x-forwarded-for': client })).status;
    for (let n = 0; n < 9; n++) await ask('198.51.100.1');
    expect(mails.length).toBeLessThan(6);
    expect(await ask('198.51.100.1')).toBe(429);
    expect(await ask('203.0.113.1')).toBe(200);
    expect(await ask('203.0.113.1')).toBe(429);
  });

  it('belongs to one account, whoever else asks for it or has a code for it on the way', async () => {
    const olaf = bearer((await server.register('Olaf')).token);
    await set(ADDRESS, olaf);
    const late = code();
    await have(ADDRESS);
    const taken = { status: 409, body: { error: 'emailTaken' } };
    expect(await confirm(late, olaf)).toMatchObject(taken);
    const before = mails.length;
    expect(await set(ADDRESS, olaf)).toMatchObject(taken);
    expect(mails).toHaveLength(before);
    expect(server.auth.accounts.byEmail(ADDRESS)?.id).toBe(id);
  });

  it('tells the one before of a change, which leads back to the account for a week', async () => {
    await have(ADDRESS);
    await server.auth.outbox.idle();
    expect(notices).toMatchObject([{ to: FIRST, text: expect.stringContaining('Snems') }]);
    expect(notices[0]?.text).not.toContain('snems@');
    server.pass(6 * DAY);
    expect((await reset(await askReset(FIRST), code())).status).toBe(200);
    // The account has it again, and the other one leads nowhere.
    expect(stored()).toEqual([{ id, address: FIRST }]);
    await leadNowhere(ADDRESS);
  });

  /** Asks for a reset by each address and expects that none leads to an account. */
  const leadNowhere = async (...addresses: readonly string[]): Promise<void> => {
    for (const email of addresses)
      expect((await post('email/reset', { email })).body).toEqual({ error: 'emailUnknown' });
  };
  /** Whether each notice so far tells a way back, by the address it went to. */
  const promised = async () => {
    await server.auth.outbox.idle();
    return notices.map(({ to, text }) => [to, text.includes('Forgot your password?')]);
  };

  it('leads back alone, past everything that came after it, and for no longer than a week', async () => {
    const [thiefs, another] = ['thief@mail.example', 'another@mail.example'];
    // The owner is still signed in and takes a third address, but the thief's must not lead back for that.
    for (const next of [thiefs, ADDRESS, another]) {
      await have(next);
      server.pass(DAY);
    }
    expect(await promised()).toEqual([
      [FIRST, true],
      [thiefs, false],
      [ADDRESS, false],
    ]);
    await leadNowhere(thiefs, ADDRESS);
    server.pass(3 * DAY);
    const last = await askReset(FIRST);
    const lastCode = code();
    server.pass(DAY);
    await leadNowhere(FIRST, thiefs, ADDRESS);
    expect((await reset(last, lastCode)).body).toEqual({ error: 'codeEnded' });
    expect(stored()).toEqual([{ id, address: another }]);
  });

  it('is forgotten once it leads back no more, at the next sign-in of anybody or start of the server', async () => {
    const former = () => server.database.all('SELECT address FROM former_emails');
    const signIn = () => post('login', { login: 'Snems', password: PASSWORD });
    await have(ADDRESS);
    await signIn();
    expect(former()).toEqual([{ address: FIRST }]);
    server.pass(7 * DAY);
    await signIn();
    expect(former()).toEqual([]);

    await have(FIRST);
    expect(former()).toEqual([{ address: ADDRESS }]);
    const options = { database: server.database, cookieDomain: null, trustForwardedFor: false };
    new Auth({ ...options, enabled: false, now: () => Date.UTC(2031, 0, 1) });
    expect(former()).toEqual([]);
  });

  it('leads back after a theft that followed a change by its owner, whose newer address does not', async () => {
    await have(ADDRESS);
    server.pass(DAY);
    await have('thief@mail.example');
    expect(await promised()).toEqual([
      [FIRST, true],
      [ADDRESS, false],
    ]);
    await leadNowhere(ADDRESS);
    expect((await reset(await askReset(FIRST), code())).status).toBe(200);
    expect(stored()).toEqual([{ id, address: FIRST }]);
    await leadNowhere('thief@mail.example');
  });

  it('stands in the way of no newer one once another account has it', async () => {
    await have(ADDRESS);
    await have(FIRST, bearer((await server.register('Olaf')).token));
    await have('thief@mail.example');
    expect(await promised()).toContainEqual([ADDRESS, true]);
    expect((await reset(await askReset(ADDRESS), code())).status).toBe(200);
    expect(stored()).toContainEqual({ id, address: ADDRESS });
  });

  it('comes back for good when its owner puts it back, whatever a thief put in between', async () => {
    const thiefs = ['thief@mail.example', 'another@mail.example'];
    for (const next of [...thiefs, FIRST]) {
      await have(next);
      server.pass(DAY);
    }
    expect(await promised()).toEqual([
      [FIRST, true],
      [thiefs[0], false],
      [thiefs[1], false],
    ]);
    await leadNowhere(...thiefs);
    server.pass(3 * DAY);
    await leadNowhere(...thiefs);
    // It is as if it had never been away: the next change gives it a whole week again.
    await have('later@mail.example');
    server.pass(6 * DAY);
    expect((await reset(await askReset(FIRST), code())).status).toBe(200);
  });

  it('is told of a change in the language it was confirmed in, whatever the change asks for', async () => {
    const signUp = async (name: string, email: string, language: string) => {
      const body = { name, email, language, password: PASSWORD, terms: 1, transport: 'token' };
      const { registration } = RegistrationAnswer.parse((await post('register', body)).body);
      const made = await post('register/confirm', { registration, code: code() });
      return bearer(SignedInAnswer.parse(made.body).token ?? '');
    };
    const change = async (email: string, language: string, headers: Record<string, string>) => {
      await post('email', { email, language, password: PASSWORD }, headers);
      expect((await confirm(code(), headers)).status).toBe(200);
      await server.auth.outbox.idle();
    };
    const outsider = server.auth.accounts.create({ name: 'Outsider', terms: 1, passwordHash: null });
    const later = bearer(server.auth.sessions.start(outsider?.id ?? '', 'token'));
    await change('later@mail.example', 'ger', later);
    expect(notices).toEqual([]);

    await change('thief1@mail.example', 'chs', later);
    await change('thief2@mail.example', 'chs', await signUp('Olaf', 'olaf@mail.example', 'pol'));
    await change('thief3@mail.example', 'chs', await signUp('Anna', 'anna@mail.example', 'tlh'));
    expect(notices.map(({ to, html }) => [to, /<html lang="([^"]+)"/.exec(html)?.[1]])).toEqual([
      ['later@mail.example', 'de'],
      ['olaf@mail.example', 'pl'],
      // A language this server does not know.
      ['anna@mail.example', 'en'],
    ]);
  });

  it('resets nothing any more once somebody else has it or the account is gone', async () => {
    await have(ADDRESS);
    const olaf = await server.register('Olaf');
    server.auth.emails.confirm(olaf.id, { address: FIRST, language: 'eng' });
    expect((await reset(await askReset(FIRST), code())).body).toMatchObject({ account: { name: 'Olaf' } });

    const last = await askReset(ADDRESS);
    await post('delete', { password: PASSWORD }, mine);
    expect((await reset(last, code())).body).toEqual({ error: 'codeEnded' });
    expect(stored()).toEqual([{ id: olaf.id, address: FIRST }]);
    expect(server.database.all('SELECT * FROM former_emails WHERE account_id = ?', id)).toEqual([]);
  });

  it('keeps the code that arrived when another could not be sent', async () => {
    await set(ADDRESS);
    const arrived = code();
    sending = async () => {
      throw new Error('mail.example answered 500');
    };
    expect((await set(ADDRESS)).body).toEqual({ error: 'mailNotSent' });
    expect((await confirm(arrived)).status).toBe(200);
  });

  it('tells its owner when the mail did not go out, and logs neither the address nor the code', async () => {
    await have(ADDRESS);
    sending = async () => {
      throw new Error('mail.example answered 500');
    };
    expect(await set('other@mail.example')).toMatchObject({ status: 503, body: { error: 'mailNotSent' } });
    const me = await server.call('GET', '/v1/auth/me', undefined, mine);
    expect(AccountAnswer.parse(me.body).account.nextEmail).toBeNull();
    expect((await post('email/reset', { email: ADDRESS })).body).toEqual({ error: 'mailNotSent' });
    expect(logged.filter((line) => line.includes('mail not sent'))).toHaveLength(2);
    expect(logged.join('\n')).not.toMatch(/snems@|other@|\d{6}/);
  });

  it('shows in the health report that the last mails failed, whoever waited for them', async () => {
    const health = async () => (await server.call('GET', '/healthz')).body;
    await set(ADDRESS);
    sending = async () => {
      throw new Error('mail.example answered 429 daily_quota_exceeded');
    };
    // The mail to the address before goes behind the answer.
    expect((await confirm(code())).status).toBe(200);
    await server.auth.outbox.idle();
    await set('second@mail.example');
    expect(await health()).toMatchObject({ mail: { failing: false } });
    await set('third@mail.example');
    expect(await health()).toMatchObject({ mail: { failing: true } });
    sending = async () => undefined;
    await set('fourth@mail.example');
    expect(await health()).toMatchObject({ mail: { failing: false } });
  });

  it('is offered only where mail can be sent', async () => {
    const mute = await startAuthServer({ mailer: null });
    try {
      const { token } = await mute.register('Snems');
      const calls = [
        ['email', { email: ADDRESS, password: PASSWORD }],
        ['email/reset', { email: ADDRESS }],
      ] as const;
      for (const [path, body] of calls) {
        const answer = await mute.call('POST', `/v1/auth/${path}`, body, bearer(token));
        expect(answer).toMatchObject({ status: 404, body: { error: 'notOffered' } });
      }
    } finally {
      await mute.close();
    }
  });

  it('writes in the language the game asks for, says what the code is for and holds no link', async () => {
    await have(ADDRESS);
    const signUp = { name: 'Olaf', password: PASSWORD, terms: 1 };
    const texts: string[] = [];
    for (const language of [...LANGUAGES, 'tlh']) {
      const written = async (path: string, body: object): Promise<Mail> => {
        server.pass(DAY);
        await post(path, { ...body, language }, mine);
        return mails.at(-1) ?? expect.fail('no mail');
      };
      const withCode = [
        await written('register', { ...signUp, email: 'olaf@mail.example' }),
        await written('email', { email: 'other@mail.example', password: PASSWORD }),
        await written('email/reset', { email: ADDRESS }),
      ];
      for (const mail of withCode) {
        expect(codeOf(mail)).toHaveLength(6);
        expect(mail.html).toContain(codeOf(mail));
      }
      for (const { text, html } of withCode) expect(text + html).not.toMatch(/https?:|href|\{\{/);
      const reset = withCode.at(-1);
      expect(reset).toMatchObject({
        text: expect.stringContaining('Snems'),
        html: expect.stringContaining('Snems'),
      });
      texts.push(...withCode.map(({ text }) => text.split('\n')[0] ?? ''));
    }
    // A language this server does not know gets the English ones.
    expect(new Set(texts).size).toBe(3 * LANGUAGES.length);
    expect(texts.at(-3)).toBe('Type this code in Open Northland to create your account:');
  });
});
