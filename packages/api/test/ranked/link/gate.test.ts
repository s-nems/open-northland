import { generateKeyPairSync } from 'node:crypto';
import {
  MAX_OFFICIAL_REQUEST_BYTES,
  OFFICIAL_CLOCK_TOLERANCE_MS,
  OFFICIAL_ROUTES,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type RankedServer, startRankedServer } from '../../support/ranked-server.js';

const { stakes } = OFFICIAL_ROUTES;

describe('who may speak as a relay', () => {
  let server: RankedServer;
  let accounts: readonly [string, string];
  beforeEach(async () => {
    server = await startRankedServer();
    server.ranked.seasons.start('First');
    accounts = [server.join('Ann'), server.join('Bea')];
  });
  afterEach(() => server.close());

  it('refuses everybody but a listed relay under its own key, all in the same words', async () => {
    const { eu, na } = server;
    const body = { accounts };
    expect((await eu.json('POST', stakes, body)).status).toBe(200);
    const stranger = generateKeyPairSync('ed25519').privateKey;
    const answers = [
      await eu.json('POST', stakes, body, { relay: 'ap' }),
      await eu.json('POST', stakes, body, { relay: na.id }),
      await eu.json('POST', stakes, body, { key: stranger }),
      await eu.json('POST', stakes, body, { path: OFFICIAL_ROUTES.sync }),
      await eu.json('POST', stakes, body, { path: `${stakes}?a=1` }),
    ];
    for (const { status, body: refusal } of answers) {
      expect([status, refusal]).toEqual([401, { error: 'relayRefused' }]);
    }
    const unsigned = await fetch(`${server.url}${stakes}`, { method: 'POST', body: JSON.stringify(body) });
    expect(unsigned.status).toBe(401);
  });

  it('refuses a body that is not the signed one', async () => {
    const other = Buffer.from(JSON.stringify({ accounts: [...accounts].reverse() }));
    expect(await server.eu.json('POST', stakes, { accounts }, { bytes: other })).toMatchObject({
      status: 422,
      body: { error: 'bodyDamaged' },
    });
  });

  it('tells a relay with a wrong clock the right time', async () => {
    const { eu } = server;
    const within = server.now - OFFICIAL_CLOCK_TOLERANCE_MS;
    expect((await eu.json('POST', stakes, { accounts }, { time: within })).status).toBe(200);
    const refused = await eu.json('POST', stakes, { accounts }, { time: within - 1 });
    expect(refused).toEqual({ status: 401, body: { error: 'clockOff' }, time: server.now });
    expect(server.logged.at(-1)).toMatchObject({ event: 'relay refused', fields: { relay: 'eu' } });
  });

  it('answers a request sent again as it was the first time', async () => {
    const [ann, bea] = accounts;
    const time = server.now;
    const start = { map: 'first', speed: 3, at: time, sentAt: time };
    const players = [
      { account: ann, seat: 0, nation: 1 },
      { account: bea, seat: 1, nation: 2 },
    ];
    const path = OFFICIAL_ROUTES.match('m');
    for (let sent = 0; sent < 2; sent += 1) {
      expect((await server.eu.json('PUT', path, { ...start, players }, { time })).status).toBe(204);
      server.pass(1000);
    }
    expect(server.ranked.matches.count({})).toBe(1);
  });

  it('gives each relay a budget of its own, which strangers cannot spend', async () => {
    const { eu, na } = server;
    const flood = async (send: () => Promise<{ readonly status: number }>): Promise<number> => {
      const statuses = await Promise.all(Array.from({ length: 50 }, send));
      return statuses.filter(({ status }) => status === 429).length;
    };
    let refused = 0;
    for (let round = 0; round < 80 && refused === 0; round += 1) {
      refused = await flood(() => eu.json('POST', stakes, { accounts }));
    }
    expect(refused).toBeGreaterThan(0);
    expect(await flood(() => na.json('POST', stakes, { accounts }, { relay: 'eu' }))).toBe(0);
    expect((await na.json('POST', stakes, { accounts })).status).toBe(200);
  });

  it('answers unknown routes and bad bodies with a code and the reason in the log', async () => {
    const { eu } = server;
    expect((await eu.json('POST', '/v1/relay/nothing', {})).body).toEqual({ error: 'notFound' });
    expect((await eu.json('POST', OFFICIAL_ROUTES.match('m'), {})).body).toEqual({
      error: 'methodNotAllowed',
    });
    expect(await eu.json('POST', stakes, { accounts: [] })).toMatchObject({
      status: 400,
      body: { error: 'badRequest' },
    });
    expect(server.logged.at(-1)?.fields?.reason).toMatch(/stakes\.accounts/);
    const large = Buffer.alloc(MAX_OFFICIAL_REQUEST_BYTES + 1, ' ');
    expect((await eu.send('POST', stakes, large, 'application/json')).body).toEqual({
      error: 'bodyTooLarge',
    });
  });
});
