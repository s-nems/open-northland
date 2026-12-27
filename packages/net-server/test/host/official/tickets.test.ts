import { describe, expect, it } from 'vitest';
import { Tickets } from '../../../src/host/official/tickets.js';
import { AccountsServer } from '../../support/accounts-server.js';
import { standing } from '../../support/official-host.js';

const NOW = Date.UTC(2026, 9, 25, 12);

describe('tickets', () => {
  const time = { ms: NOW };
  const desk = () => {
    time.ms = NOW;
    const server = new AccountsServer(() => time.ms);
    const tickets = new Tickets('eu', () => time.ms);
    tickets.learnKey(server.ticketKey);
    return { server, tickets };
  };
  const ania = standing('Ania', { rating: 1612, games: 14, won: 9, lost: 5 });

  it('prove an account, for a ranked room with its standing, each once', () => {
    const { server, tickets } = desk();
    const ticket = server.ticket(ania);
    expect(tickets.takeRanked(ticket)).toEqual(ania);
    expect(tickets.takeRanked(ticket)).toEqual({ code: 'ticketUsed' });
    expect(tickets.takeRanked(server.ticket(ania))).toEqual(ania);
    const entry = server.entryTicket(ania);
    expect(tickets.takeEntry(entry)).toEqual({ account: ania.account, name: ania.name });
    expect(tickets.takeEntry(entry)).toEqual({ code: 'ticketUsed' });
  });

  it('are good for one of the two alone', () => {
    const { server, tickets } = desk();
    const [entry, ranked] = [server.entryTicket(ania), server.ticket(ania)];
    expect(tickets.takeRanked(entry)).toEqual({ code: 'ticketInvalid' });
    expect(tickets.takeEntry(ranked)).toEqual({ code: 'ticketInvalid' });
    // Refused as the wrong kind, neither is spent.
    expect(tickets.takeEntry(entry)).toMatchObject({ name: 'Ania' });
    expect(tickets.takeRanked(ranked)).toEqual(ania);
  });

  it('are given by a server with accounts alone, as far as it was heard', () => {
    const { server, tickets } = desk();
    expect(new Tickets('eu', () => NOW).given).toBeNull();
    expect(tickets.given).toBe(true);
    tickets.learnKey(null);
    expect(tickets.given).toBe(false);
    expect(tickets.takeEntry(server.entryTicket(ania))).toEqual({ code: 'ticketInvalid' });
  });

  it('run out by the server’s clock', () => {
    const { server, tickets } = desk();
    const ticket = server.ticket(ania, { exp: NOW + 1 });
    time.ms = NOW + 1;
    expect(tickets.takeRanked(ticket)).toEqual({ code: 'ticketExpired' });
  });

  it('prove nothing when signed by another key, changed, made for another relay or no ticket at all', () => {
    const { server, tickets } = desk();
    const good = server.ticket(ania);
    const [payload = '', signature = ''] = good.split('.');
    const richer = Buffer.from(Buffer.from(payload, 'base64url').toString().replace('1612', '2612')).toString(
      'base64url',
    );
    for (const ticket of [
      new AccountsServer(() => NOW).ticket(ania),
      `${richer}.${signature}`,
      server.ticket(ania, { relay: 'na' }),
      `${payload}.`,
      'a.b',
    ])
      expect(tickets.takeRanked(ticket)).toEqual({ code: 'ticketInvalid' });
    expect(new Tickets('eu', () => NOW).takeRanked(good)).toEqual({ code: 'ticketInvalid' });
  });
});
