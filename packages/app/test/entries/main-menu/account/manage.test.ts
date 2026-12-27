// @vitest-environment jsdom
import type { OutsideDoor } from '@open-northland/client-shell/api/outside';
import type { Account } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { afterEach, expect, it, vi } from 'vitest';
import { openAccount } from '../../../../src/entries/main-menu/account/manage.js';
import { CODE, OGAR, ok, playerOver, refuse, screen } from './support.js';

const copy = messages().account;
const google = (text: string): string => formatMessage(text, { service: 'Google' });
const PASSWORD = 'three brown bears';
const GOOGLE_ONLY: Account = { ...OGAR, email: null, logins: ['google'] };
const NEW_ADDRESS = 'new@mail.example';

const renamed = vi.fn();
afterEach(() => {
  document.body.replaceChildren();
  renamed.mockClear();
});

async function opened(account: Account, answers: Parameters<typeof playerOver>[0], door?: OutsideDoor) {
  const over = playerOver({ '/v1/auth/me': () => ok({ account }), ...answers }, door ?? null);
  openAccount(document.body, over.account, renamed);
  await vi.waitFor(() => screen.button(copy.signOut));
  return over;
}

it('deletes the account only once its name is typed and the password is right', async () => {
  const { account, sent } = await opened(OGAR, {
    '/v1/auth/delete': ({ password }) => (password === PASSWORD ? { status: 204 } : refuse('wrongPassword')),
  });
  screen.button(copy.delete.open).click();
  expect(screen.text()).toContain(copy.delete.recordings);
  expect(screen.text()).toContain(copy.delete.stays);
  screen.send('Olaf', PASSWORD);
  expect(screen.text()).toContain(copy.delete.notYourName);
  expect(sent('/v1/auth/delete')).toEqual([]);
  screen.send('Ogar', 'a guess');
  await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.wrongPassword));
  screen.send('Ogar', PASSWORD);
  await vi.waitFor(() => expect(screen.title()).toBe(copy.delete.doneTitle));
  expect(screen.text()).toContain(copy.delete.done);
  expect(account.current).toBeNull();
  screen.escape();
  expect(screen.dialog()).toBeNull();
});

it('lets an account without a password confirm a change by signing in again', async () => {
  let fresh = false;
  const door: OutsideDoor = () => {
    fresh = true;
    return {
      returned: Promise.resolve({ ok: true, value: { state: 'done', account: GOOGLE_ONLY } }),
      complete: vi.fn(),
      cancel: () => undefined,
    };
  };
  const waiting: Account = { ...GOOGLE_ONLY, nextEmail: 'n***@mail.example' };
  const answers = {
    '/v1/auth/email': () => (fresh ? ok({ account: waiting }) : refuse('signInAgain')),
  };
  await opened(GOOGLE_ONLY, answers, door);
  screen.button(copy.manage.addEmail).click();
  screen.send(NEW_ADDRESS);
  await vi.waitFor(() => screen.button(google(copy.continueWith)).click());
  await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
  screen.button(copy.close).click();
});

it('changes the address once the code sent to the new one comes back, also after the window was closed', async () => {
  let account = OGAR;
  const { account: player, sent } = await opened(OGAR, {
    '/v1/auth/me': () => ok({ account }),
    '/v1/auth/email': () => {
      account = { ...OGAR, nextEmail: 'n***@mail.example' };
      return ok({ account });
    },
    '/v1/auth/email/confirm': () => {
      account = { ...OGAR, email: 'n***@mail.example' };
      return ok({ account });
    },
  });
  screen.button(copy.manage.changeEmail).click();
  screen.send(NEW_ADDRESS, PASSWORD);
  await vi.waitFor(() => screen.button(copy.code.again).click());
  await vi.waitFor(() => expect(screen.text()).toContain(copy.code.sentAgain));
  expect(sent('/v1/auth/email')).toMatchObject([{ password: PASSWORD }, { password: PASSWORD }]);
  screen.button(copy.close).click();
  expect(screen.dialog()).toBeNull();
  openAccount(document.body, player, renamed);
  await vi.waitFor(() => expect(screen.text()).toContain(copy.manage.nextEmail));
  screen.button(copy.manage.enterCode).click();
  screen.send(CODE);
  await vi.waitFor(() => expect(screen.text()).toContain(copy.manage.emailAdded));
  expect(screen.text()).not.toContain(copy.manage.nextEmail);
  screen.escape();
});

it('asks for an address before the first password', async () => {
  let account = GOOGLE_ONLY;
  const { sent } = await opened(GOOGLE_ONLY, {
    '/v1/auth/email': () => {
      account = { ...account, nextEmail: 'n***@mail.example' };
      return ok({ account });
    },
    '/v1/auth/email/confirm': () => {
      account = { ...account, email: 'n***@mail.example', nextEmail: null };
      return ok({ account });
    },
    '/v1/auth/password': () => ok({ account: { ...account, logins: ['password', 'google'] } }),
  });
  screen.button(copy.manage.setPassword).click();
  expect(screen.text()).toContain(copy.manage.passwordEmail);
  screen.send(NEW_ADDRESS);
  await vi.waitFor(() => expect(screen.title()).toBe(copy.code.title));
  screen.send(CODE);
  await vi.waitFor(() => expect(screen.title()).toBe(copy.manage.setPassword));
  screen.send(PASSWORD);
  await vi.waitFor(() => expect(screen.text()).toContain(copy.manage.passwordChanged));
  expect(sent('/v1/auth/password')).toEqual([{ password: PASSWORD }]);
  screen.escape();
});

it('does not offer to take the last way in away', async () => {
  await opened(GOOGLE_ONLY, {});
  expect(() => screen.button(google(copy.manage.disconnectTitle))).toThrow('no button');
  screen.escape();
  await opened({ ...OGAR, logins: ['password', 'google'] }, {});
  screen.button(google(copy.manage.disconnectTitle));
  screen.escape();
});

it('keeps another flag without another name, which costs none of the changes a player has', async () => {
  const { sent } = await opened(OGAR, { '/v1/auth/name': () => ok({ account: { ...OGAR, name: 'Olaf' } }) });
  screen.button(copy.manage.changeName).click();
  screen.send('Ogar');
  await vi.waitFor(() => screen.button(copy.signOut));
  expect(renamed).not.toHaveBeenCalled();
  screen.button(copy.manage.changeName).click();
  [...(screen.dialog()?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    .find(({ textContent }) => textContent?.includes(messages().network.noFlag))
    ?.click();
  screen.send('Ogar');
  await vi.waitFor(() => screen.button(copy.signOut));
  expect(renamed).toHaveBeenCalledOnce();
  expect(sent('/v1/auth/name')).toEqual([]);
  screen.button(copy.manage.changeName).click();
  screen.send('Olaf');
  await vi.waitFor(() => expect(renamed).toHaveBeenCalledTimes(2));
  expect(sent('/v1/auth/name')).toHaveLength(1);
  screen.escape();
});

it('leads to a new sign-in when the session ended meanwhile', async () => {
  await opened(OGAR, { '/v1/auth/name': () => refuse('signedOut') });
  screen.button(copy.manage.changeName).click();
  screen.send('Olaf');
  await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.signedOut));
  screen.escape();
  expect(screen.dialog()).toBeNull();
});
