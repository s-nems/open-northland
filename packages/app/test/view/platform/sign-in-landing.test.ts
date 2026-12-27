// @vitest-environment jsdom

import { waitForLandings } from '@open-northland/client-shell/api/sign-in-landing';
import { messages } from '@open-northland/i18n';
import { afterEach, expect, it, vi } from 'vitest';
import { showSignInLanding } from '../../../src/view/platform/sign-in-landing.js';

const copy = messages().account.outside;

function windowAt(href: string) {
  const page = { close: vi.fn(), location: { href, replace: vi.fn() } };
  return { ...page, land: () => showSignInLanding({ code: 'c', state: 's' }, page as unknown as Window) };
}

afterEach(() => document.body.replaceChildren());

it('goes once a page of the game took what it brought', async () => {
  const stop = waitForLandings(({ state }) => state === 's');
  const { land, close, location } = windowAt('http://127.0.0.1:5173/?code=c&state=s');
  await land();
  stop();
  expect(close).toHaveBeenCalledOnce();
  expect(location.replace).not.toHaveBeenCalled();
  expect(document.body.textContent).toBe(copy.landed);
});

it('looks for the page under the other name of the machine, and says so when nobody waits there either', async () => {
  // It waits for a sign-in of its own.
  const stop = waitForLandings(({ state }) => state === 'of another page');
  const first = windowAt('http://127.0.0.1:5173/?code=c&state=s');
  await first.land();
  stop();
  expect(first.location.replace).toHaveBeenCalledExactlyOnceWith('http://localhost:5173/?code=c&state=s');
  const second = windowAt('http://localhost:5173/?code=c&state=s');
  await second.land();
  expect(document.body.textContent).toBe(copy.unawaited);
  expect(second.close).not.toHaveBeenCalled();
});
