import { EmailResetAnswer, LANGUAGES, NewCodeAnswer, SignedInAnswer } from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Mail } from '../../../src/mail/mailer.js';
import { type AuthServer, bearer, PASSWORD, startAuthServer } from '../../support/auth-fixture.js';

const MINUTE = 60_000;
const DAY = 86_400_000;
const ADDRESS = 'snems@mail.example';
const NEW_PASSWORD = 'two oxen, one cart';

describe('the recovery address', () => {
  let server: AuthServer;
  let mails: Mail[];
  let sending: () => Promise<void>;
  let logged: string[];
  let id: string;
  let mine: Record<string, string>;
  beforeEach(async () => {
    mails = [];
    logged = [];
    sending = async () => undefined;
    server = await startAuthServer({
      mailer: {
        send: async (mail) => {
          await sending();
          mails.push(mail);
        },
      },
      log: (event, fields) => logged.push(JSON.stringify([event, fields])),
    });
    const registered = await server.register('Snems');
    id = registered.id;
    mine = bearer(registered.token);
  });
  afterEach(() => server.close());

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    server.call('POST', `/v1/auth/${path}`, body, headers);
  const set = (email: string, headers = mine) => post('email', { email, password: PASSWORD }, headers);
  /** The code of the last mail. */
  const code = (): string => /^\d{6}$/m.exec(mails.at(-1)?.text ?? '')?.[0] ?? '';
  const wrong = (right: string): string => String((Number(right) + 1) % 1_000_000).padStart(6, '0');
  const confirm = (typed: string, headers = mine) => post('email/confirm', { code: typed }, headers);
  const have = async (email: string, headers = mine): Promise<void> => {
    await set(email, headers);
    expect((await confirm(code(), headers)).status).toBe(200);
  };
  const askReset = async (email: string, headers: Record<string, string> = {}): Promise<string> => {
    const { reset } = EmailResetAnswer.parse((await post('email/reset', { email }, headers)).body);
    await server.auth.outbox.idle();
    return reset;
  };
  const reset = (asked: string, typed: string, password = NEW_PASSWORD) =>
    post('email/reset/confirm', { reset: asked, code: typed, password, transport: 'token' });
  const stored = () => server.database.all('SELECT account_id AS id, address FROM recovery_emails');

  it('is stored once the code of its mail comes back', async () => {
    expect((await post('email', { email: ADDRESS }, mine)).body).toEqual({ error: 'wrongPassword' });
    expect((await set('snems@localhost')).body).toEqual({ error: 'emailInvalid' });
    expect(mails).toEqual([]);

    const waiting = await set(' Snems@Mail.Example ');
    expect(waiting.body).toMatchObject({
      account: { email: { masked: 's***@mail.example', confirmed: false } },
    });
    expect(mails).toMatchObject([{ to: ADDRESS }]);
    expect(stored()).toEqual([]);
    expect(await confirm(wrong(code()))).toMatchObject({ status: 403, body: { error: 'wrongCode' } });
    const confirmed = await confirm(code().replace(/^.../, '$& '));
    expect(confirmed.body).toMatchObject({
      account: { email: { masked: 's***@mail.example', confirmed: true } },
    });
    expect(stored()).toEqual([{ id, address: ADDRESS }]);
    expect((await confirm(code())).body).toEqual({ error: 'codeEnded' });

    // The old one counts until another is confirmed, and is not asked for twice.
    await set('other@mail.example');
    expect(stored()).toEqual([{ id, address: ADDRESS }]);
    await confirm(code());
    expect(stored()).toEqual([{ id, address: 'other@mail.example' }]);
    await set('other@mail.example');
    expect(mails).toHaveLength(2);
  });

  it('needs a code that is fresh, the latest and not guessed at', async () => {
    await set(ADDRESS);
    const first = code();
    server.pass(15 * MINUTE);
    expect(await confirm(first)).toMatchObject({ status: 410, body: { error: 'codeEnded' } });
    await set(ADDRESS);
    for (let n = 0; n < 5; n++) expect((await confirm(wrong(code()))).body).toEqual({ error: 'wrongCode' });
    expect((await confirm(code())).body).toEqual({ error: 'codeEnded' });
    expect(stored()).toEqual([]);
  });

  it('sets a new password by a code, which ends every session, other login and the old recovery code', async () => {
    const recoveryCode = NewCodeAnswer.shape.recoveryCode.parse(
      ((await post('recovery-code', { password: PASSWORD }, mine)).body as { recoveryCode: string })
        .recoveryCode,
    );
    await have(ADDRESS);
    server.auth.outsideLogins.add(id, 'google', 'thief');
    const asked = await askReset('SNEMS@mail.example');
    expect(mails.at(-1)?.text).toContain('Snems');
    expect((await reset(asked, wrong(code()))).body).toEqual({ error: 'wrongCode' });
    // A password that will not do costs no code.
    expect((await reset(asked, code(), 'password')).body).toMatchObject({ error: 'passwordInvalid' });
    const answers = await Promise.all([reset(asked, code()), reset(asked, code())]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 410]);
    const recovered = NewCodeAnswer.parse(answers.find(({ status }) => status === 200)?.body);
    expect(recovered.account).toMatchObject({
      id,
      name: 'Snems',
      logins: ['password'],
      email: { confirmed: true },
    });
    expect((await server.call('GET', '/v1/auth/me', undefined, mine)).status).toBe(401);
    const old = { name: 'Snems', code: recoveryCode, password: PASSWORD };
    expect((await post('recover', old)).status).toBe(401);
    expect((await post('login', { name: 'Snems', password: NEW_PASSWORD })).status).toBe(200);
  });

  it('answers a reset the same whether or not anybody has the address', async () => {
    await have(ADDRESS);
    // A mail that hangs holds up no answer.
    let finish = (): void => undefined;
    sending = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const seen = new Set<string>();
    for (const [n, email] of [ADDRESS, 'nobody@mail.example'].entries()) {
      const client = { 'x-forwarded-for': `203.0.113.${n}` };
      const kinds: unknown[] = [];
      let asked = '';
      // The first of three an hour went to the confirmation.
      if (n === 1) await post('email/reset', { email }, client);
      for (let ask = 0; ask < 5; ask++) {
        const answer = await post('email/reset', { email }, client);
        kinds.push([answer.status, Object.keys(answer.body as object), answer.headers.get('retry-after')]);
        if (answer.status === 200) asked = EmailResetAnswer.parse(answer.body).reset;
      }
      for (let guess = 0; guess < 6; guess++) kinds.push((await reset(asked, '')).body);
      seen.add(JSON.stringify(kinds));
    }
    expect([...seen]).toHaveLength(1);
    expect([...seen][0]).toMatch(/200.*429.*wrongCode.*codeEnded/);
    sending = async () => undefined;
    finish();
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

  it('sends no address many mails, and still one to its owner after strangers asked for them', async () => {
    await have(ADDRESS);
    const ask = async (client: string) =>
      (await post('email/reset', { email: ADDRESS }, { 'x-forwarded-for': client })).status;
    for (let n = 0; n < 9; n++) await ask('198.51.100.1');
    await server.auth.outbox.idle();
    expect(mails.length).toBeLessThan(6);
    expect(await ask('198.51.100.1')).toBe(429);
    expect(await ask('203.0.113.1')).toBe(200);
    expect(await ask('203.0.113.1')).toBe(429);
    // One client cannot write to the whole world either.
    const spam = async (n: number) =>
      (await post('email/reset', { email: `n${n}@mail.example` }, { 'x-forwarded-for': '198.51.100.2' }))
        .status;
    let sent = 0;
    while ((await spam(sent)) === 200) sent += 1;
    expect(sent).toBeLessThan(20);
  });

  it('belongs to one account, which only who reads its mail is told', async () => {
    await have(ADDRESS);
    const olaf = bearer((await server.register('Olaf')).token);
    expect((await set(ADDRESS, olaf)).body).toMatchObject({ account: { email: { confirmed: false } } });
    expect(await confirm(code(), olaf)).toMatchObject({ status: 409, body: { error: 'emailTaken' } });
    expect(stored()).toEqual([{ id, address: ADDRESS }]);
  });

  it('goes for the password, and with it every way through it', async () => {
    await have(ADDRESS);
    const asked = await askReset(ADDRESS);
    const sent = code();
    expect((await post('email/remove', {}, mine)).body).toEqual({ error: 'wrongPassword' });
    const removed = await post('email/remove', { password: PASSWORD }, mine);
    expect(SignedInAnswer.parse(removed.body).account.email).toBeNull();
    expect(stored()).toEqual([]);
    expect((await reset(asked, sent)).body).toEqual({ error: 'codeEnded' });
    await askReset(ADDRESS);
    expect(mails).toHaveLength(2);

    await have('other@mail.example');
    await post('delete', { password: PASSWORD }, mine);
    expect(stored()).toEqual([]);
  });

  it('tells its owner when the mail did not go out, and logs neither the address nor the code', async () => {
    await have(ADDRESS);
    sending = async () => {
      throw new Error('mail.example answered 500');
    };
    expect(await set('other@mail.example')).toMatchObject({ status: 503, body: { error: 'mailNotSent' } });
    await askReset(ADDRESS);
    expect(logged.filter((line) => line.includes('mail not sent'))).toHaveLength(2);
    expect(logged.join('\n')).not.toMatch(/snems@|other@|\d{6}/);
  });

  it('is offered only where mail can be sent', async () => {
    const mute = await startAuthServer();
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

  it('writes in the language the game asks for, in both forms and without a link', async () => {
    await have(ADDRESS);
    const subjects = new Set<string>();
    for (const language of [...LANGUAGES, 'tlh']) {
      server.pass(DAY);
      await post('email/reset', { email: ADDRESS, language });
      await server.auth.outbox.idle();
      const { subject = '', text = '', html = '' } = mails.at(-1) ?? {};
      subjects.add(subject);
      for (const form of [text, html]) {
        expect(form).toContain(code());
        expect(form).toContain('Snems');
        expect(form).not.toMatch(/https?:|href|\{\{/);
      }
    }
    expect(subjects.size).toBe(LANGUAGES.length);
    expect(mails.at(-1)?.subject).toBe('Your Open Northland code');
  });
});
