import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { Account, RankedTicketAnswer, RankedTicketError } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { expect, it, vi } from 'vitest';
import { entryTicketFor } from '../../../../../src/entries/main-menu/network/entry/ticket.js';
import { OGAR, ok, playerOver } from '../../account/support.js';

type Answer = ApiResult<RankedTicketAnswer, RankedTicketError>;
const UNREACHABLE = { ok: false, error: { error: 'unreachable' } } as const;

function asking(who: ApiResult<Account | null>, answer: Answer) {
  const ticket = vi.fn(async () => answer);
  const ask = () =>
    entryTicketFor('wss://eu.example/', { account: { refresh: async () => who }, api: { ticket } });
  return { ask, ticket };
}

it('gets the player onto the relay it is asked for, under the name of the account', async () => {
  const { ask, ticket } = asking(
    { ok: true, value: OGAR },
    { ok: true, value: { ticket: 'a.b', expiresAt: '2030-01-01T00:00:00Z' } },
  );
  await expect(ask()).resolves.toEqual({
    ok: true,
    account: OGAR.id,
    nick: 'Ogar',
    ticket: 'a.b',
  });
  expect(ticket).toHaveBeenCalledExactlyOnceWith({ for: 'entry', address: 'wss://eu.example/' });
});

it('says why there is none, and whether a sign-in would help', async () => {
  const { account, network } = messages();
  const nobody = asking({ ok: true, value: null }, UNREACHABLE);
  await expect(nobody.ask()).resolves.toEqual({ ok: false, text: account.errors.signedOut, signedOut: true });
  expect(nobody.ticket).not.toHaveBeenCalled();
  const away = { ok: false, text: account.errors.unreachable, signedOut: false };
  await expect(asking(UNREACHABLE, UNREACHABLE).ask()).resolves.toEqual(away);
  await expect(asking({ ok: true, value: OGAR }, UNREACHABLE).ask()).resolves.toEqual(away);
  const refused = (error: RankedTicketError) => asking({ ok: true, value: OGAR }, { ok: false, error }).ask();
  await expect(refused({ error: 'relayUnknown' })).resolves.toMatchObject({
    text: network.entry.unknownServer,
  });
  await expect(refused({ error: 'signedOut' })).resolves.toMatchObject({ signedOut: true });
});

it('is of the player another tab signed in since this page asked last', async () => {
  let me = OGAR;
  const { account } = playerOver({ '/v1/auth/me': () => ok({ account: me }) });
  await account.signedIn();
  me = { ...OGAR, id: 'fedcba9876543210', name: 'Bjorn' };
  const ticket = async () =>
    ({ ok: true, value: { ticket: 'a.b', expiresAt: '2030-01-01T00:00:00Z' } }) as const;
  await expect(entryTicketFor('wss://eu.example/', { account, api: { ticket } })).resolves.toMatchObject({
    account: me.id,
    nick: 'Bjorn',
  });
});
