// @vitest-environment jsdom

import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { Account, RankedRegion, RankedTicketAnswer, RankedTicketError } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { describe, expect, it, vi } from 'vitest';
import {
  type TicketServices,
  ticketFor,
} from '../../../../../src/entries/main-menu/network/ranked/ticket.js';

const OGAR = { id: '0123456789abcdef', name: 'Ogar' } as unknown as Account;
type Answer = ApiResult<RankedTicketAnswer, RankedTicketError>;
const TICKET: Answer = { ok: true, value: { ticket: 'a.b', expiresAt: '2030-01-01T00:00:00Z' } };
const refusal = (error: RankedTicketError): Answer => ({ ok: false, error });

/** A server that answers the tickets in order, for a player signed in as `who`, and a sign-in window that
 *  ends as `signsIn`. */
function world(who: Account | null, answers: readonly Answer[], signsIn: Account | null = OGAR) {
  const left = [...answers];
  const ticket = vi.fn(async () => {
    const next = left.shift();
    if (next === undefined) throw new Error('asked for one ticket too many');
    return next;
  });
  const signIn = vi.fn(async () => signsIn);
  const account = { signedIn: async () => ({ ok: true, value: who }) };
  const services = { account, api: { ticket }, signIn } as unknown as TicketServices;
  const ask = (address: string | null = 'wss://eu.example/', region?: RankedRegion) =>
    ticketFor(document.createElement('div'), address, region, services);
  return { ask, ticket, signIn };
}

describe('a ticket to a ranked room', () => {
  it('is asked for the address the room is at, with the region the player is known to be in', async () => {
    const { ask, ticket, signIn } = world(OGAR, [TICKET, TICKET]);
    await expect(ask('wss://na.example/')).resolves.toEqual({ ok: true, ticket: 'a.b' });
    expect(ticket).toHaveBeenLastCalledWith({ for: 'ranked', address: 'wss://na.example/' });
    await ask('wss://na.example/', 'ap');
    expect(ticket).toHaveBeenLastCalledWith({ for: 'ranked', address: 'wss://na.example/', region: 'ap' });
    expect(signIn).not.toHaveBeenCalled();
  });

  it('goes on after the sign-in of a player without a session, or with one that ended', async () => {
    const fresh = world(null, [TICKET]);
    await expect(fresh.ask()).resolves.toMatchObject({ ok: true });
    const ended = world(OGAR, [refusal({ error: 'signedOut' }), TICKET]);
    await expect(ended.ask()).resolves.toMatchObject({ ok: true });
    for (const { signIn } of [fresh, ended]) expect(signIn).toHaveBeenCalledOnce();
  });

  it('is called off without a word when the player closes the sign-in window', async () => {
    const { ask, ticket } = world(null, [], null);
    await expect(ask()).resolves.toEqual({ ok: false, text: null });
    expect(ticket).not.toHaveBeenCalled();
  });

  it('says in words why there is none, and where a match still runs', async () => {
    const { networkRanked, account, network } = messages();
    const said = async (error: RankedTicketError) => world(OGAR, [refusal(error)]).ask();
    await expect(said({ error: 'rankedBanned' })).resolves.toMatchObject({
      text: networkRanked.entering.banned,
    });
    await expect(said({ error: 'rankedClosed' })).resolves.toMatchObject({
      text: networkRanked.status.closed,
      shut: 'closed',
    });
    await expect(said({ error: 'relayUnknown' })).resolves.toEqual({
      ok: false,
      text: networkRanked.status.notHere,
    });
    await expect(said({ error: 'internal' })).resolves.toMatchObject({ text: account.errors.internal });
    await expect(said({ error: 'matchRunning', match: 'm', relay: 'ap' })).resolves.toEqual({
      ok: false,
      text: formatMessage(networkRanked.entering.matchRunning, { region: network.regions.ap }),
      matchOn: 'ap',
    });
    await expect(world(OGAR, []).ask(null)).resolves.toMatchObject({ text: networkRanked.status.notHere });
  });
});
