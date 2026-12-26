import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedTicketAnswer, RankedTicketError } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { expect, it, vi } from 'vitest';
import { entryTicketFor } from '../../../../../src/entries/main-menu/network/entry/ticket.js';
import { OGAR } from '../../account/support.js';

type Answer = ApiResult<RankedTicketAnswer, RankedTicketError>;
const ADDRESS = 'wss://eu.example/';

/** Asks for a page that takes the player for Ogar. */
function asking(answer: Answer) {
  const ticket = vi.fn(async () => answer);
  const refresh = vi.fn(async () => ({ ok: true, value: OGAR }) as const);
  const ask = () => entryTicketFor(ADDRESS, { account: { ...OGAR, refresh }, api: { ticket } });
  return { ask, ticket, refresh };
}
const ticketOf = (account: RankedTicketAnswer['account']): Answer => ({
  ok: true,
  value: { ticket: 'a.b', expiresAt: '2030-01-01T00:00:00Z', account },
});

it('gets the player onto the relay it is asked for by one request, which names the account', async () => {
  const { ask, ticket, refresh } = asking(ticketOf({ id: OGAR.id, name: OGAR.name }));
  await expect(ask()).resolves.toEqual({ ok: true, account: OGAR.id, nick: 'Ogar', ticket: 'a.b' });
  expect(ticket).toHaveBeenCalledExactlyOnceWith({ for: 'entry', address: ADDRESS });
  expect(refresh).not.toHaveBeenCalled();
});

it('is of the player another tab signed in since, whom the page then asks about', async () => {
  const bjorn = { id: 'fedcba9876543210', name: 'Bjorn' };
  const { ask, refresh } = asking(ticketOf(bjorn));
  await expect(ask()).resolves.toMatchObject({ account: bjorn.id, nick: 'Bjorn' });
  expect(refresh).toHaveBeenCalledOnce();
  const renamed = asking(ticketOf({ id: OGAR.id, name: 'Ogre' }));
  await expect(renamed.ask()).resolves.toMatchObject({ nick: 'Ogre' });
  expect(renamed.refresh).toHaveBeenCalledOnce();
});

it('says why there is none, and whether a sign-in or another relay would help', async () => {
  const { account, network } = messages();
  const refused = (error: RankedTicketError | { readonly error: 'unreachable' }) =>
    asking({ ok: false, error }).ask();
  await expect(refused({ error: 'signedOut' })).resolves.toEqual({
    ok: false,
    text: account.errors.signedOut,
    signedOut: true,
    relayUnknown: false,
  });
  await expect(refused({ error: 'notOffered' })).resolves.toEqual({
    ok: false,
    text: network.entry.accountsOff,
    signedOut: true,
    relayUnknown: false,
  });
  await expect(refused({ error: 'relayUnknown' })).resolves.toEqual({
    ok: false,
    text: network.entry.unknownServer,
    signedOut: false,
    relayUnknown: true,
  });
  await expect(refused({ error: 'unreachable' })).resolves.toMatchObject({
    text: account.errors.unreachable,
    signedOut: false,
  });
});
