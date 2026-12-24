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
const GOOGLE_ONLY: Account = { ...OGAR, logins: ['google'] };

afterEach(() => document.body.replaceChildren());

async function opened(account: Account, answers: Parameters<typeof playerOver>[0], door?: OutsideDoor) {
  const over = playerOver({ '/v1/auth/me': () => ok({ account }), ...answers }, door ?? null);
  openAccount(document.body, over.account);
  await vi.waitFor(() => screen.button(copy.signOut));
  return over;
}

it('deletes the account only once its name is typed and the password is right', async () => {
  const { account, sent } = await opened(OGAR, {
    '/v1/auth/delete': ({ password }) => (password === PASSWORD ? { status: 204 } : refuse('wrongPassword')),
  });
  screen.button(copy.delete.open).click();
  expect(screen.text()).toContain(copy.delete.replays);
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
  const answers = {
    '/v1/auth/recovery-code': () => (fresh ? ok({ recoveryCode: CODE }) : refuse('signInAgain')),
  };
  await opened(GOOGLE_ONLY, answers, door);
  screen.button(copy.manage.newCodeTitle).click();
  screen.send();
  await vi.waitFor(() => screen.button(google(copy.continueWith)).click());
  await vi.waitFor(() => expect(screen.text()).toContain(CODE));
  screen.button(copy.code.done).click();
  expect(screen.title()).toBe(copy.title);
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

it('leads to a new sign-in when the session ended meanwhile', async () => {
  await opened(OGAR, { '/v1/auth/name': () => refuse('signedOut') });
  screen.button(copy.manage.changeName).click();
  screen.send('Olaf');
  await vi.waitFor(() => expect(screen.text()).toContain(copy.errors.signedOut));
  screen.escape();
  expect(screen.dialog()).toBeNull();
});
