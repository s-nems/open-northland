import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type RankedServer, startRankedServer } from '../../support/ranked-server.js';

describe('reports of players', () => {
  let server: RankedServer;
  let ann: string;
  let bea: string;
  let token: string;
  beforeEach(async () => {
    server = await startRankedServer();
    server.ranked.seasons.start('First');
    ann = server.join('Ann');
    bea = server.join('Bea');
    token = server.signIn(ann);
    server.play('m', bea, ann, 1);
  });
  afterEach(() => server.close());

  const report = (body: object, as: string | undefined = token, match = 'm') =>
    server.call(
      'POST',
      `/v1/ranked/matches/${match}/report`,
      { player: bea, reason: 'abuse', note: '', ...body },
      as,
    );
  const kept = () => server.ranked.reports.list({}, 10);

  it('keeps one of each player for a match, also of one who only watched', async () => {
    expect((await report({ note: ' insults \n' })).status).toBe(204);
    expect((await report({ reason: 'cheating' })).status).toBe(204);
    server.pass(1000);
    expect((await report({ reason: 'name' }, server.signIn(server.join('Cid')))).status).toBe(204);
    expect(kept()).toMatchObject([
      { match: 'm', byName: 'Cid', playerName: 'Bea', reason: 'name', note: '' },
      { match: 'm', byName: 'Ann', playerName: 'Bea', reason: 'abuse', note: 'insults' },
    ]);
  });

  it('refuses what names no match, no player of it or no reason, and whoever is not signed in', async () => {
    const answers = [
      await report({}, token, 'none'),
      await report({ player: server.join('Cid') }),
      await report({ reason: 'boring' }),
      await report({ note: 'x'.repeat(501) }),
      await report({}, 'x'.repeat(43)),
    ];
    expect(await Promise.all(answers.map(async (answer) => [answer.status, await answer.json()]))).toEqual([
      [404, { error: 'notFound' }],
      [400, { error: 'badRequest' }],
      [400, { error: 'badRequest' }],
      [400, { error: 'badRequest' }],
      [401, { error: 'signedOut' }],
    ]);
    expect(kept()).toEqual([]);
  });

  it('leaves the open reads beside its path to everybody', async () => {
    const read = await server.call('GET', '/v1/ranked/matches/m');
    expect(read.headers.get('access-control-allow-origin')).toBe('*');
    expect((await server.call('GET', '/v1/ranked/matches/m/report')).status).toBe(405);
  });

  it('forgets the words of a deleted account and keeps those about one', async () => {
    await report({ note: 'my own words' });
    await report({ player: ann, note: 'about Ann' }, server.signIn(bea));
    server.accounts.erase(ann);
    expect(kept().map(({ byName, playerName, note }) => [byName, playerName, note])).toEqual(
      expect.arrayContaining([
        [null, 'Bea', ''],
        ['Bea', null, 'about Ann'],
      ]),
    );
  });
});
