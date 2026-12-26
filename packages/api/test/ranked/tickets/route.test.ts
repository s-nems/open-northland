import { createPublicKey, verify } from 'node:crypto';
import {
  ACCOUNT_NAME_LENGTH,
  type RankedRegion,
  RankedTicketAnswer,
  RankedTicketError,
} from '@open-northland/data';
import {
  type OfficialTicket,
  parseSyncAnswer,
  parseTicketPayload,
  splitTicket,
  TICKET_LIFETIME_MS,
  TICKET_VERSION,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MATCH_SILENCE_MS } from '../../../src/ranked/link/live-matches.js';
import { type RankedServer, startRankedServer } from '../../support/ranked-server.js';

const TICKETS = '/v1/ranked/tickets';

describe('tickets', () => {
  let server: RankedServer;
  let ann: string;
  let token: string;
  beforeEach(async () => {
    server = await startRankedServer();
    server.ranked.seasons.start('First');
    ann = server.join('Ann');
    token = server.signIn(ann);
  });
  afterEach(() => server.close());

  const ask = (relay: 'eu' | 'na' = 'eu', as: string | undefined = token) =>
    askAt(`wss://${relay}.example`, as);
  const askAt = (address: string, as = token, region: RankedRegion | undefined = 'ap') =>
    server.call('POST', TICKETS, { for: 'ranked', address, region }, as);
  const enter = (address: string, as = token) => server.call('POST', TICKETS, { for: 'entry', address }, as);
  const refusal = async (answer: Promise<Response>) => {
    const response = await answer;
    return { status: response.status, body: RankedTicketError.parse(await response.json()) };
  };
  /** Reads a ticket as a relay does, with the key its sync brought. */
  const read = async (ticket: string): Promise<OfficialTicket> => {
    const { payload, signature } = splitTicket(ticket) ?? expect.fail('no ticket');
    const { ticketKey } = parseSyncAnswer((await server.na.sync()).body);
    const x = ticketKey ?? expect.fail('no key');
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
    expect(verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64url'))).toBe(true);
    return parseTicketPayload(JSON.parse(Buffer.from(payload, 'base64url').toString()));
  };

  it('says who the player is and how they stand, signed for one relay, and notes the region', async () => {
    const bea = server.join('Bea');
    server.play('m', ann, bea, 1);
    const response = await ask();
    expect(response.status).toBe(200);
    const { ticket, expiresAt, account } = RankedTicketAnswer.parse(await response.json());
    expect(account).toEqual({ id: ann, name: 'Ann' });
    const read1 = await read(ticket);
    expect(read1).toMatchObject({
      for: 'ranked',
      account: ann,
      name: 'Ann',
      rating: 1601,
      games: 1,
      won: 1,
      lost: 0,
      relay: 'eu',
      exp: server.now + TICKET_LIFETIME_MS,
    });
    expect(Date.parse(expiresAt)).toBe(read1.exp);
    expect(server.ranked.players.region(1, ann)).toBe('ap');
    const again = RankedTicketAnswer.parse(await (await ask()).json());
    expect((await read(again.ticket)).nonce).not.toBe(read1.nonce);
  });

  it('lets every account onto a relay, also one that no ranked match is open to', async () => {
    server.ranked.players.setBanned(ann, true);
    server.settings = null;
    await server.eu.start('m', ann, server.join('Bea'));
    const { ticket } = RankedTicketAnswer.parse(await (await enter('wss://na.example')).json());
    expect(await read(ticket)).toEqual({
      v: TICKET_VERSION,
      for: 'entry',
      account: ann,
      name: 'Ann',
      relay: 'na',
      exp: server.now + TICKET_LIFETIME_MS,
      nonce: expect.any(String),
    });
    expect(server.ranked.players.region(1, ann)).toBeNull();
    expect(await refusal(enter('wss://evil.example'))).toEqual({
      status: 404,
      body: { error: 'relayUnknown' },
    });
    expect(await refusal(enter('wss://na.example', 'x'.repeat(43)))).toMatchObject({ status: 401 });
  });

  it('is for the official relay at the address the game is connected to, and for no other address', async () => {
    const { ticket } = RankedTicketAnswer.parse(await (await askAt('WSS://na.example/')).json());
    expect((await read(ticket)).relay).toBe('na');
    for (const address of ['wss://evil.example', 'ws://eu.example', 'eu']) {
      expect(await refusal(askAt(address)), address).toEqual({
        status: 404,
        body: { error: 'relayUnknown' },
      });
    }
  });

  it('leaves the region as it was when the game names none, at first the one of the relay', async () => {
    const regionAfter = async (region?: RankedRegion) => {
      await server.call('POST', TICKETS, { for: 'ranked', address: 'wss://na.example', region }, token);
      return server.ranked.players.region(1, ann);
    };
    expect(await regionAfter()).toBe('na');
    expect(await regionAfter('ap')).toBe('ap');
    expect(await regionAfter()).toBe('ap');
  });

  it('has room for the longest name', async () => {
    const name = '𠀋'.repeat(ACCOUNT_NAME_LENGTH.maxUnits / 2);
    const as = server.signIn(server.join(name));
    const { ticket } = RankedTicketAnswer.parse(await (await ask('eu', as)).json());
    expect((await read(ticket)).name).toBe(name);
  });

  it('starts a newcomer at the common rating', async () => {
    const { ticket } = RankedTicketAnswer.parse(await (await ask()).json());
    expect(await read(ticket)).toMatchObject({ rating: 1500, games: 0 });
  });

  it('refuses whoever may not play now, and says why', async () => {
    expect(await refusal(ask('eu', 'x'.repeat(43)))).toEqual({ status: 401, body: { error: 'signedOut' } });
    server.ranked.players.setBanned(ann, true);
    expect(await refusal(ask())).toEqual({ status: 403, body: { error: 'rankedBanned' } });
    server.ranked.players.setBanned(ann, false);
    server.settings = { ...(server.settings ?? expect.fail()), accepting: false };
    expect(await refusal(ask())).toEqual({ status: 409, body: { error: 'rankedClosed' } });
    expect(server.ranked.players.region(1, ann)).toBeNull();
  });

  it('refuses a player whose match on another relay still runs, until that relay is long silent', async () => {
    await server.eu.start('m', ann, server.join('Bea'));
    expect(await refusal(ask('na'))).toEqual({
      status: 409,
      body: { error: 'matchRunning', match: 'm', relay: 'eu' },
    });
    expect((await ask('eu')).status).toBe(200);
    server.pass(MATCH_SILENCE_MS + 1);
    await server.service.sweep();
    expect((await ask('na')).status).toBe(200);
  });

  it('gives one account a bounded number', async () => {
    const statuses = await Promise.all(Array.from({ length: 70 }, async () => (await ask()).status));
    expect(statuses.filter((status) => status === 200)).toHaveLength(60);
    expect(statuses).toContain(429);
  });
});
