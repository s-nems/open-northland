import { RankedConfigAnswer, RankedLadderAnswer } from '@open-northland/data';
import { parseSyncAnswer } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closedSettings } from '../../src/ranked/settings.js';
import { SETTINGS } from '../support/ranked-fixture.js';
import { type RankedServer, startRankedServer } from '../support/ranked-server.js';

describe('ranked play on a server whose accounts are switched off', () => {
  let server: RankedServer;
  let ann: string;
  let bea: string;
  beforeEach(async () => {
    server = await startRankedServer({ accounts: false });
    server.ranked.seasons.start('First');
    [ann, bea] = [server.join('Ann'), server.join('Bea')];
    server.play('won', ann, bea, 1);
    server.settings = await closedSettings({ current: async () => SETTINGS }).current();
  });
  afterEach(() => server.close());

  it('gives no ticket and takes no report, and does not call a session of before ended', async () => {
    const token = server.signIn(ann);
    const calls = [
      ['/v1/ranked/tickets', { for: 'entry', address: 'wss://eu.example' }],
      ['/v1/ranked/tickets', { for: 'ranked', address: 'wss://eu.example', region: 'eu' }],
      ['/v1/ranked/matches/won/report', { player: bea, reason: 'abuse', note: '' }],
    ] as const;
    for (const [path, body] of calls) {
      const answer = await server.call('POST', path, body, token);
      expect([answer.status, await answer.json()], path).toEqual([404, { error: 'notOffered' }]);
    }
    expect(server.ranked.reports.list({ match: null, player: null }, 1)).toEqual([]);
    expect(server.database.all('SELECT account_id AS id FROM sessions')).toEqual([{ id: ann }]);
  });

  it('is closed for the relays and the game, and the ladder stays', async () => {
    const { settings, season, ticketKey } = parseSyncAnswer((await server.eu.sync()).body);
    expect(settings).toMatchObject({ accepting: false });
    expect(ticketKey).toBeNull();
    expect(season).toMatchObject({ name: 'First' });
    const config = RankedConfigAnswer.parse(await (await server.call('GET', '/v1/ranked/config')).json());
    expect(config).toMatchObject({ open: false, season: { name: 'First' } });
    const ladder = RankedLadderAnswer.parse(await (await server.call('GET', '/v1/ranked/ladder')).json());
    expect(ladder.rows.map(({ player }) => player.name)).toEqual(['Ann', 'Bea']);
  });

  it('still takes the result of a match that was under way', async () => {
    server.start('late', ann, bea);
    expect(await server.eu.result('late', { winner: bea })).toMatchObject({
      status: 200,
      body: { state: 'rated' },
    });
  });
});
