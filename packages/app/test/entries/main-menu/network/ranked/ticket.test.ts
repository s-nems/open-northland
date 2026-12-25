import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedTicketAnswer, RankedTicketError } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { describe, expect, it, vi } from 'vitest';
import { ticketFor } from '../../../../../src/entries/main-menu/network/ranked/ticket.js';

type Answer = ApiResult<RankedTicketAnswer, RankedTicketError>;
const ADDRESS = 'wss://na.example/';
const TICKET: Answer = {
  ok: true,
  value: {
    ticket: 'a.b',
    expiresAt: '2030-01-01T00:00:00Z',
    account: { id: '0123456789abcdef', name: 'Ogar' },
  },
};

describe('a ticket to a ranked room', () => {
  it('is asked for the address the room is at, with the region the player is known to be in', async () => {
    const api = { ticket: vi.fn(async () => TICKET) };
    await expect(ticketFor(ADDRESS, undefined, api)).resolves.toEqual({ ok: true, ticket: 'a.b' });
    expect(api.ticket).toHaveBeenLastCalledWith({ for: 'ranked', address: ADDRESS });
    await ticketFor(ADDRESS, 'ap', api);
    expect(api.ticket).toHaveBeenLastCalledWith({ for: 'ranked', address: ADDRESS, region: 'ap' });
    expect(api.ticket).toHaveBeenCalledTimes(2);
  });

  it('says in words why there is none, and where a match still runs', async () => {
    const { networkRanked, account, network } = messages();
    const said = (error: RankedTicketError) =>
      ticketFor(ADDRESS, undefined, { ticket: async () => ({ ok: false, error }) });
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
    await expect(said({ error: 'signedOut' })).resolves.toMatchObject({ text: account.errors.signedOut });
  });
});
