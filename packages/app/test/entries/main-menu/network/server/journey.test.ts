// @vitest-environment jsdom

import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { messages } from '@open-northland/i18n';
import { expect, it, vi } from 'vitest';
import { entryTicketFor } from '../../../../../src/entries/main-menu/network/entry/ticket.js';
import { OGAR, playerOver, refuse } from '../../account/support.js';
import { NICK } from '../rooms.js';
import { button, EU, fakeConnection, freshPage, lobby, NA, reached, settle } from '../screen-support.js';

const { account, network, networkRelay } = messages();
freshPage();

it('goes on by itself from a region that does not let the player in, and says so after the last one', async () => {
  const [america, europe, again] = [fakeConnection(NA), fakeConnection(EU), fakeConnection(NA)];
  const { screen, urls, text } = lobby([america, europe, again]);
  await reached(america);
  america.link({ state: 'reconnecting' });
  await reached(europe);
  expect(america.dispose).toHaveBeenCalledOnce();
  expect(text()).not.toContain(network.entry.noRegion);
  europe.link({ state: 'reconnecting' });
  await vi.waitFor(() => expect(text()).toContain(network.entry.noRegion));
  expect(urls()).toEqual([NA, EU]);
  // Pressed again, it starts from the nearest anew.
  button(screen.element, networkRelay.retry).click();
  await reached(again);
  expect(urls()).toEqual([NA, EU, NA]);
  screen.dispose();
});

it('says what a region gave as its reason rather than that none answers', async () => {
  const [america, europe] = [fakeConnection(NA), fakeConnection(EU)];
  const { screen, text } = lobby([america, europe]);
  await reached(america);
  america.link({ state: 'closed', reason: 'accountsUnreachable' });
  await reached(europe);
  europe.link({ state: 'reconnecting' });
  await vi.waitFor(() => expect(text()).toContain(networkRelay.reasons.accountsUnreachable));
  expect(text()).not.toContain(network.entry.noRegion);
  screen.dispose();
});

it('gives a region that opens the link and stays silent a while, and no more', async () => {
  vi.useFakeTimers();
  const [america, europe] = [fakeConnection(NA), fakeConnection(EU)];
  const { screen, urls } = lobby([america, europe]);
  // However long the page takes to get its own worker.
  await vi.advanceTimersByTimeAsync(60_000);
  america.link({ state: 'ok' });
  await vi.advanceTimersByTimeAsync(5000);
  expect(urls()).toEqual([NA]);
  await vi.advanceTimersByTimeAsync(5000);
  expect(urls()).toEqual([NA, EU]);
  screen.dispose();
});

it('tries the next region where the account is not good on one, and none without a ticket at all', async () => {
  const refused = { ok: false, text: 'why not', signedOut: false } as const;
  const europe = fakeConnection(EU);
  const unknown = lobby([europe], {
    entryTicket: async (url) =>
      url === NA
        ? { ...refused, relayUnknown: true }
        : { ok: true, account: OGAR.id, nick: NICK, ticket: 'entry.ticket' },
  });
  await reached(europe);
  expect(unknown.urls()).toEqual([EU]);
  unknown.screen.dispose();

  const america = fakeConnection(NA);
  const none = lobby([america], { entryTicket: async () => ({ ...refused, relayUnknown: false }) });
  await reached(america);
  america.link({ state: 'closed', reason: 'ticketRequired' });
  await settle();
  expect(none.text()).toContain(refused.text);
  expect(none.urls()).toEqual([NA]);
  none.screen.dispose();
});

it('tries no other region when the page cannot run its network worker, and says why', async () => {
  const america = fakeConnection(NA);
  const { screen, urls, text } = lobby([america]);
  await reached(america);
  america.failure('worker', new Error('the worker did not load'));
  await settle();
  expect(text()).toContain('the worker did not load');
  expect(button(screen.element, networkRelay.retry).disabled).toBe(false);
  expect(urls()).toEqual([NA]);
  screen.dispose();
});

it('stops where the player leaves the screen', async () => {
  const america = fakeConnection(NA);
  const { screen, urls } = lobby([america]);
  await reached(america);
  screen.dispose();
  america.link({ state: 'closed' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(urls()).toEqual([NA]);
});

it('leaves no connection behind that was only being made when the player left the screen', async () => {
  const america = fakeConnection(NA);
  let make: () => void = () => undefined;
  const { screen } = lobby([], {
    connect: () =>
      new Promise((resolve) => {
        make = () => resolve(america.connection);
      }),
  });
  await settle();
  screen.dispose();
  make();
  await settle();
  expect(america.dispose).toHaveBeenCalledExactlyOnceWith(false);
  expect(america.listened()).toBe(false);
});

it('says that the sign-in ended where the accounts server knows of none', async () => {
  const { account: player, client } = playerOver(
    { '/v1/ranked/tickets': () => refuse('signedOut') },
    null,
    OGAR,
  );
  const api = new RankedApi(client);
  const { screen, text } = lobby([], {
    account: () => player,
    entryTicket: (address) => entryTicketFor(address, { account: player, api }),
  });
  await vi.waitFor(() => expect(text()).toContain(account.create));
  expect(text()).toContain(account.errors.signedOut);
  screen.dispose();
});
