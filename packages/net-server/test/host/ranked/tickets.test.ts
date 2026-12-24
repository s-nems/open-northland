import { describe, expect, it } from 'vitest';
import { Tickets } from '../../../src/host/ranked/tickets.js';
import { AccountsServer } from '../../support/accounts-server.js';
import { standing } from '../../support/ranked-host.js';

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
  const ania = standing('Ania', { rating: 1612, games: 14, won: 9, lost: 5, earlyExits: 1 });

  it('prove an account with its standing, each once', () => {
    const { server, tickets } = desk();
    const ticket = server.ticket(ania);
    expect(tickets.take(ticket)).toEqual(ania);
    expect(tickets.take(ticket)).toEqual({ code: 'ticketUsed' });
    expect(tickets.take(server.ticket(ania))).toEqual(ania);
  });

  it('run out by the server’s clock', () => {
    const { server, tickets } = desk();
    const ticket = server.ticket(ania, { exp: NOW + 1 });
    time.ms = NOW + 1;
    expect(tickets.take(ticket)).toEqual({ code: 'ticketExpired' });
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
      expect(tickets.take(ticket)).toEqual({ code: 'ticketInvalid' });
    expect(new Tickets('eu', () => NOW).take(good)).toEqual({ code: 'ticketInvalid' });
  });
});
