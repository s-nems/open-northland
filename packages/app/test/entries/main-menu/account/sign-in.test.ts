// @vitest-environment jsdom
import { ForeignServerError } from '@open-northland/client-shell/api/client';
import type { OutsideDoor } from '@open-northland/client-shell/api/outside';
import { currentLocale, formatMessage, messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountButton, requireAccount } from '../../../../src/entries/main-menu/account/index.js';
import { CODE, OGAR, ok, playerOver, refuse, screen } from './support.js';

const copy = messages().account;
const PASSWORD = 'three brown bears';
const signedIn = () => ok({ account: OGAR });

afterEach(() => document.body.replaceChildren());

/** An action that needs an account, with the window it opened. */
async function action(...player: Parameters<typeof playerOver>) {
  const over = playerOver(...player);
  const result = requireAccount(document.body, over.account);
  await vi.waitFor(() => expect(screen.dialog()?.querySelector('form')).toBeTruthy());
  return { ...over, result };
}

describe('an action that needs an account', () => {
  it('goes on at once for a player signed in, also when only the server knew', async () => {
    const { account } = playerOver({ '/v1/auth/me': signedIn });
    await expect(requireAccount(document.body, account)).resolves.toEqual(OGAR);
    await expect(requireAccount(document.body, account)).resolves.toEqual(OGAR);
    expect(screen.dialog()).toBeNull();
  });

  it('waits for the sign-in, over a wrong password too', async () => {
    const { result, sent } = await action({
      '/v1/auth/login': ({ password }) => (password === PASSWORD ? signedIn() : refuse('wrongCredentials')),
    });
    screen.send('Ogar', 'a guess');
    await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.wrongCredentials));
    screen.send('Ogar', PASSWORD);
    await expect(result).resolves.toEqual(OGAR);
    expect(screen.dialog()).toBeNull();
    expect(sent('/v1/auth/login')).toHaveLength(2);
  });

  it('offers no sign-up and no new password where the server sends no mail', async () => {
    const features = { accounts: true, google: false, discord: false, email: false, terms: 1 };
    await action({ '/v1/auth/features': () => ok(features) });
    expect(screen.text()).toContain(copy.noSignUp);
    for (const link of [copy.create, copy.forgotten]) expect(() => screen.button(link)).toThrow('no button');
    screen.escape();
  });

  it('is called off when the player closes the window, a step at a time', async () => {
    const { result } = await action({});
    screen.button(copy.create).click();
    expect(screen.title()).toBe(copy.create);
    screen.escape();
    expect(screen.title()).toBe(copy.signIn);
    screen.escape();
    await expect(result).resolves.toBeNull();
  });

  it('shares one window among actions', async () => {
    const { account, result } = await action({ '/v1/auth/login': signedIn });
    const second = requireAccount(document.body, account);
    expect(document.querySelectorAll('dialog')).toHaveLength(1);
    screen.send('Ogar', PASSWORD);
    await expect(Promise.all([result, second])).resolves.toEqual([OGAR, OGAR]);
  });

  it('offers another try when the server does not answer', async () => {
    let down = true;
    const { account } = playerOver({
      '/v1/auth/me': () => {
        if (down) throw new Error('down');
        return refuse('signedOut');
      },
    });
    void requireAccount(document.body, account);
    await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.unreachable));
    down = false;
    screen.button(copy.retry).click();
    await vi.waitFor(() => screen.button(copy.create));
    screen.escape();
  });
});

it("says why nobody can sign in on the server of a link, and leads back to the game's own", async () => {
  window.history.replaceState(null, '', '/?menu=multiplayer&api=https://evil.example');
  const { account } = playerOver({
    '/v1/auth/me': () => {
      throw new ForeignServerError('https://evil.example/this-is-the-game');
    },
  });
  void requireAccount(document.body, account);
  const text = formatMessage(copy.errors.foreignServer, { server: 'evil.example' });
  await vi.waitFor(() => expect(screen.text()).toContain(text));
  expect(screen.dialog()?.querySelector('input')).toBeNull();
  const link = screen.dialog()?.querySelector('a');
  expect(link?.textContent).toBe(copy.ownServer);
  expect(link?.search).toBe('?menu=multiplayer');
  screen.escape();
  window.history.replaceState(null, '', '/');
});

describe('a new account', () => {
  const ADDRESS = 'ogar@mail.example';
  const registered = () => ok({ registration: 'registration-1' });

  it('is checked before the server is asked, and made once the mailed code comes back', async () => {
    const { result, sent } = await action({
      '/v1/auth/register': registered,
      '/v1/auth/register/confirm': ({ code }) => (code === CODE ? signedIn() : refuse('wrongCode')),
    });
    screen.button(copy.create).click();
    const links = [...(screen.dialog()?.querySelectorAll<HTMLAnchorElement>('a[href*="/terms/"]') ?? [])];
    expect(links.map(({ textContent, hash }) => [textContent, hash])).toEqual([
      [copy.terms.link, ''],
      [copy.terms.privacyLink, '#privacy'],
    ]);
    screen.send('Og', 'ogar', 'short');
    for (const problem of [copy.errors.nameShort, copy.errors.emailInvalid]) {
      expect(screen.text()).toContain(problem);
    }
    expect(sent('/v1/auth/register')).toEqual([]);
    screen.send('Ogar', ADDRESS, PASSWORD);
    await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
    expect(screen.text()).toContain(ADDRESS);
    const asked = { name: 'Ogar', email: ADDRESS, password: PASSWORD, terms: 1, language: currentLocale() };
    expect(sent('/v1/auth/register')).toMatchObject([asked]);
    // A digit left out costs no try.
    screen.send('12345');
    expect(sent('/v1/auth/register/confirm')).toEqual([]);
    screen.send('654321');
    await vi.waitFor(() => expect(sent('/v1/auth/register/confirm')).toHaveLength(1));
    screen.send(CODE);
    await expect(result).resolves.toEqual(OGAR);
    expect(sent('/v1/auth/register/confirm')).toEqual([
      { registration: 'registration-1', code: '654321' },
      { registration: 'registration-1', code: CODE },
    ]);
  });

  it('lets the player have another code sent, and correct the address without typing the rest', async () => {
    let count = 0;
    const { result, sent } = await action({
      '/v1/auth/register': () => ok({ registration: `registration-${++count}` }),
      '/v1/auth/register/confirm': signedIn,
    });
    screen.button(copy.create).click();
    screen.send('Ogar', 'ogra@mail.example', PASSWORD);
    await vi.waitFor(() => screen.button(copy.code.again).click());
    await vi.waitFor(() => expect(screen.text()).toContain(copy.code.sentAgain));
    screen.button(copy.code.otherEmail).click();
    expect(screen.title()).toBe(copy.create);
    // The code on its way still counts: the player may turn back to it.
    screen.button(copy.code.have).click();
    expect(screen.text()).toContain('ogra@mail.example');
    screen.escape();
    screen.send('Ogar', ADDRESS);
    await vi.waitFor(() => expect(screen.text()).toContain(ADDRESS));
    screen.send(CODE);
    await result;
    expect(sent('/v1/auth/register')).toMatchObject(
      ['ogra@mail.example', 'ogra@mail.example', ADDRESS].map((email) => ({ email, password: PASSWORD })),
    );
    expect(sent('/v1/auth/register/confirm')).toEqual([{ registration: 'registration-3', code: CODE }]);
  });

  it('waits for the code of a window closed meanwhile, but forgets the password', async () => {
    const { account, result, sent } = await action({
      '/v1/auth/register': registered,
      '/v1/auth/register/confirm': signedIn,
    });
    screen.button(copy.create).click();
    screen.send('Ogar', ADDRESS, PASSWORD);
    await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
    screen.button(copy.close).click();
    await expect(result).resolves.toBeNull();

    const again = requireAccount(document.body, account);
    await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
    expect(screen.text()).toContain(ADDRESS);
    screen.button(copy.code.again).click();
    const values = [...(screen.dialog()?.querySelectorAll('input') ?? [])].map(({ value }) => value);
    expect(values).toEqual(['Ogar', ADDRESS, '']);
    screen.escape();
    screen.escape();
    await again;
    const last = requireAccount(document.body, account);
    await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
    screen.send(CODE);
    await expect(last).resolves.toEqual(OGAR);
    expect(sent('/v1/auth/register')).toHaveLength(1);
    expect(account.mailedCode).toBeNull();
  });

  it('goes back to the name when somebody took it while the code was on its way', async () => {
    await action({
      '/v1/auth/register': registered,
      '/v1/auth/register/confirm': () => refuse('nameTaken'),
    });
    screen.button(copy.create).click();
    screen.send('Ogar', ADDRESS, PASSWORD);
    await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
    screen.send(CODE);
    await vi.waitFor(() => expect(screen.title()).toBe(copy.create));
    expect(screen.text()).toContain(copy.errors.nameTaken);
    screen.button(copy.close).click();
  });

  it('signs in by the password still in the form when the answer to the right code was lost', async () => {
    let made = false;
    const { result, sent } = await action({
      '/v1/auth/register': registered,
      '/v1/auth/register/confirm': () => {
        if (made) return refuse('codeEnded');
        made = true;
        throw new Error('the line fell');
      },
      '/v1/auth/login': () => signedIn(),
    });
    screen.button(copy.create).click();
    screen.send('Ogar', ADDRESS, PASSWORD);
    await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
    screen.send(CODE);
    await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.unreachable));
    screen.send(CODE);
    await expect(result).resolves.toEqual(OGAR);
    expect(sent('/v1/auth/login')).toMatchObject([{ login: 'Ogar', password: PASSWORD }]);
  });

  it('says that the code has ended when the password lets nobody in either', async () => {
    await action({
      '/v1/auth/register': registered,
      '/v1/auth/register/confirm': () => refuse('codeEnded'),
      '/v1/auth/login': () => refuse('wrongCredentials'),
    });
    screen.button(copy.create).click();
    screen.send('Ogar', ADDRESS, PASSWORD);
    await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
    screen.send(CODE);
    await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.codeEnded));
    expect(screen.text()).not.toContain(copy.errors.wrongCredentials);
    screen.button(copy.close).click();
  });

  it('is sent again under the terms that came into force meanwhile', async () => {
    let terms = 1;
    const { sent } = await action({
      '/v1/auth/features': () => ok({ accounts: true, google: false, discord: false, email: true, terms }),
      '/v1/auth/register': (body) => (body.terms === 2 ? registered() : refuse('termsRequired')),
    });
    terms = 2;
    screen.button(copy.create).click();
    screen.send('Ogar', ADDRESS, PASSWORD);
    await vi.waitFor(() => expect(screen.text()).toContain(copy.terms.changed));
    screen.send();
    await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
    expect(sent('/v1/auth/register')).toMatchObject([{ terms: 1 }, { terms: 2 }]);
    screen.button(copy.close).click();
  });
});

describe('a forgotten password', () => {
  it('cannot be replaced by an address no account has, which it says at once', async () => {
    await action({ '/v1/auth/email/reset': () => refuse('emailUnknown') });
    screen.button(copy.forgotten).click();
    screen.send('nobody@mail.example');
    await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.emailUnknown));
    expect(() => screen.button(copy.code.have)).toThrow('no button');
    screen.escape();
    screen.escape();
  });

  it('is replaced by the code sent to the address typed as the login', async () => {
    const { result, sent } = await action({
      '/v1/auth/login': () => refuse('wrongCredentials'),
      '/v1/auth/email/reset': () => ok({ reset: 'reset-1' }),
      '/v1/auth/email/reset/confirm': signedIn,
    });
    screen.send('ogar@mail.example', 'a guess');
    await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.wrongCredentials));
    screen.button(copy.forgotten).click();
    expect(() => screen.button(copy.code.have)).toThrow('no button');
    screen.send();
    await vi.waitFor(() => expect(screen.text()).toContain(copy.lost.others));
    screen.escape();
    screen.button(copy.code.have).click();
    expect(sent('/v1/auth/email/reset')).toEqual([{ email: 'ogar@mail.example', language: currentLocale() }]);
    screen.send(CODE, PASSWORD);
    await expect(result).resolves.toEqual(OGAR);
    expect(sent('/v1/auth/email/reset/confirm')).toMatchObject([
      { reset: 'reset-1', code: CODE, password: PASSWORD },
    ]);
  });
});

describe('another service', () => {
  const GOOGLE = formatMessage(copy.signInWith, { service: 'Google' });
  const features = () => ok({ accounts: true, google: true, discord: false, email: false, terms: 1 });

  it('lets a newcomer choose a name', async () => {
    const complete = vi.fn(async () => ({ ok: true, value: { account: OGAR } }) as const);
    const door: OutsideDoor = () => ({
      returned: Promise.resolve({ ok: true, value: { state: 'needsName', suggestedName: 'Olaf' } }),
      complete,
      cancel: () => undefined,
    });
    const { result } = await action({ '/v1/auth/features': features }, door);
    screen.button(GOOGLE).click();
    await vi.waitFor(() => expect(screen.title()).toBe(copy.outside.chooseName));
    expect(screen.dialog()?.querySelector('input')?.value).toBe('Olaf');
    screen.send('Ogar');
    await vi.waitFor(() => expect(complete).toHaveBeenCalledWith('Ogar', 1));
    // The door of this test makes no account the page would know of.
    await vi.waitFor(() => expect(screen.dialog()).toBeNull());
    await result;
  });

  it('is waited for until the player cancels, and a late return changes nothing', async () => {
    let comeBack = (): void => undefined;
    const cancel = vi.fn();
    const door: OutsideDoor = () => ({
      returned: new Promise((resolve) => {
        comeBack = () => resolve({ ok: true, value: { state: 'needsName' } });
      }),
      complete: vi.fn(),
      cancel,
    });
    await action({ '/v1/auth/features': features }, door);
    screen.button(GOOGLE).click();
    screen.button(copy.outside.cancel).click();
    expect(cancel).toHaveBeenCalledOnce();
    comeBack();
    await Promise.resolve();
    expect(screen.title()).toBe(copy.signIn);
    screen.escape();
  });
});

describe('the account button', () => {
  it('offers the sign-in, and asks nothing about a player who never had an account', async () => {
    const { account, asked } = playerOver({});
    const { element } = accountButton(account);
    await vi.waitFor(() => expect(element.hidden).toBe(false));
    expect(element.textContent).toBe(copy.signIn);
    expect(asked.map(({ path }) => path)).toEqual(['/v1/auth/features']);
  });

  it.each([null, OGAR])('is not there on a server without accounts (last account: %o)', async (last) => {
    const features = { accounts: false, google: false, discord: false, email: false, terms: 1 };
    const refused = () => refuse('notOffered');
    const answers = { '/v1/auth/features': () => ok(features), '/v1/auth/me': refused };
    const { account } = playerOver(answers, null, last);
    const { element } = accountButton(account);
    await account.features();
    await vi.waitFor(() => expect(element.hidden).toBe(true));
  });

  it('goes and comes back with the accounts of the server', async () => {
    let accounts = true;
    const features = () => ok({ accounts, google: false, discord: false, email: true, terms: 1 });
    const { account } = playerOver({ '/v1/auth/features': features });
    const { element } = accountButton(account);
    await vi.waitFor(() => expect(element.hidden).toBe(false));
    for (accounts of [false, true]) {
      await account.features(true);
      expect(element.hidden).toBe(!accounts);
    }
  });

  it('stays when the server does not answer, and its window says so', async () => {
    const { account } = playerOver({
      '/v1/auth/features': () => {
        throw new Error('down');
      },
    });
    const { element } = accountButton(account);
    await vi.waitFor(() => expect(element.hidden).toBe(false));
  });

  it('shows the last name at once, and the sign-in when that session has ended', async () => {
    const { account } = playerOver({}, null, OGAR);
    const { element } = accountButton(account);
    expect(element.textContent).toBe('Ogar');
    await vi.waitFor(() => expect(element.textContent).toBe(copy.signIn));
  });
});
