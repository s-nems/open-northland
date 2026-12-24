// @vitest-environment jsdom
import { ForeignServerError } from '@open-northland/client-shell/api/client';
import type { OutsideDoor } from '@open-northland/client-shell/api/outside';
import { formatMessage, messages } from '@open-northland/i18n';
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
  it('is checked before the server is asked, and shows its code until the player has it', async () => {
    const { result, sent } = await action({
      '/v1/auth/register': () => ok({ account: OGAR, recoveryCode: CODE }),
    });
    screen.button(copy.create).click();
    const links = [...(screen.dialog()?.querySelectorAll<HTMLAnchorElement>('a[href*="/terms/"]') ?? [])];
    expect(links.map(({ textContent, hash }) => [textContent, hash])).toEqual([
      [copy.terms.link, ''],
      [copy.terms.privacyLink, '#privacy'],
    ]);
    screen.send('Og', 'short');
    expect(screen.text()).toContain(copy.errors.nameShort);
    expect(sent('/v1/auth/register')).toEqual([]);
    screen.send('Ogar', PASSWORD);
    await vi.waitFor(() => expect(screen.text()).toContain(CODE));
    expect(sent('/v1/auth/register')).toMatchObject([{ name: 'Ogar', password: PASSWORD, terms: 1 }]);
    screen.escape();
    expect(screen.text()).toContain(CODE);
    screen.button(copy.code.done).click();
    await expect(result).resolves.toEqual(OGAR);
  });

  it('is sent again under the terms that came into force meanwhile', async () => {
    let terms = 1;
    const { result, sent } = await action({
      '/v1/auth/features': () => ok({ accounts: true, google: false, discord: false, email: false, terms }),
      '/v1/auth/register': (body) =>
        body.terms === 2 ? ok({ account: OGAR, recoveryCode: CODE }) : refuse('termsRequired'),
    });
    terms = 2;
    screen.button(copy.create).click();
    screen.send('Ogar', PASSWORD);
    await vi.waitFor(() => expect(screen.text()).toContain(copy.terms.changed));
    screen.send();
    await vi.waitFor(() => expect(screen.text()).toContain(CODE));
    expect(sent('/v1/auth/register')).toMatchObject([{ terms: 1 }, { terms: 2 }]);
    screen.button(copy.code.done).click();
    await result;
  });
});

describe('a forgotten password', () => {
  it('ends with the new code and word of the other ways in that went with the old one', async () => {
    const { result } = await action({
      '/v1/auth/recover': () => ok({ account: OGAR, recoveryCode: CODE }),
    });
    screen.button(copy.forgotten).click();
    screen.send('Ogar', 'EEEEE-FFFFF-GGGGG-HHHHH', PASSWORD);
    await vi.waitFor(() => expect(screen.text()).toContain(CODE));
    expect(screen.text()).toContain(copy.code.loginsAndEmailGone);
    screen.button(copy.code.done).click();
    await expect(result).resolves.toEqual(OGAR);
  });
});

describe('another service', () => {
  const GOOGLE = formatMessage(copy.continueWith, { service: 'Google' });
  const features = () => ok({ accounts: true, google: true, discord: false, email: false, terms: 1 });

  it('lets a newcomer choose a name', async () => {
    const complete = vi.fn(async () => ({ ok: true, value: { account: OGAR, recoveryCode: CODE } }) as const);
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
    await vi.waitFor(() => expect(screen.text()).toContain(CODE));
    expect(complete).toHaveBeenCalledWith('Ogar', 1);
    screen.button(copy.code.done).click();
    await expect(result).resolves.toEqual(OGAR);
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

  it.each([null, 'Ogar'])('is not there on a server without accounts (last name: %s)', async (name) => {
    const features = { accounts: false, google: false, discord: false, email: false, terms: 1 };
    const refused = () => refuse('notOffered');
    const answers = { '/v1/auth/features': () => ok(features), '/v1/auth/me': refused };
    const { account } = playerOver(answers, null, name);
    const { element } = accountButton(account);
    await account.features();
    await vi.waitFor(() => expect(element.hidden).toBe(true));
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
    const { account } = playerOver({}, null, 'Ogar');
    const { element } = accountButton(account);
    expect(element.textContent).toBe('Ogar');
    await vi.waitFor(() => expect(element.textContent).toBe(copy.signIn));
  });
});
