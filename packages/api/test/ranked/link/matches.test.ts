import {
  OFFICIAL_ROUTES,
  type OfficialOutcome,
  parseResultAnswer,
  parseStakesAnswer,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MATCH_SILENCE_MS } from '../../../src/ranked/link/live-matches.js';
import { DAY_MS, HOUR_MS } from '../../support/ranked-fixture.js';
import { gzipped, type RankedServer, startRankedServer } from '../../support/ranked-server.js';

describe('the matches a relay plays', () => {
  let server: RankedServer;
  let ann: string;
  let bea: string;
  const stateOf = (id: string) => server.ranked.matches.byId(id)?.state;
  beforeEach(async () => {
    server = await startRankedServer();
    server.ranked.seasons.start('First');
    ann = server.join('Ann');
    bea = server.join('Bea');
    server.pass(HOUR_MS);
  });
  afterEach(() => server.close());

  it('rates a won match and says the same when told again', async () => {
    const { eu } = server;
    expect((await eu.start('m', ann, bea)).status).toBe(204);
    server.pass(HOUR_MS);
    const first = await eu.result('m', { winner: ann, reason: 'resigned' });
    expect(parseResultAnswer(first.body)).toEqual({
      state: 'rated',
      changes: [
        { account: ann, before: 1500, after: 1607, place: 1, placeBefore: null },
        { account: bea, before: 1500, after: 1393, place: 2, placeBefore: null },
      ],
    });
    server.pass(HOUR_MS);
    expect((await eu.result('m', { winner: bea, reason: 'map' })).body).toEqual(first.body);
    expect((await eu.start('m', bea, ann)).status).toBe(204);
    expect(server.ranked.matches.byId('m')).toMatchObject({
      speed: 2,
      winner: ann,
      ending: 'resigned',
      tick: 9000,
    });
  });

  it.each<[string, Partial<OfficialOutcome>, string, string]>([
    ['nobody won', { reason: 'absent' }, 'noResult', 'unrated'],
    ['a game did not load', { reason: 'aborted', tick: 0, hash: null }, 'aborted', 'unrated'],
    ['the worlds differed', { winner: 'ann', reason: 'map', review: true }, 'review', 'review'],
    ['the reports differed', { reason: 'review', review: true }, 'review', 'review'],
    [
      'the relay stopped after the worlds differed',
      { reason: 'server', review: true },
      'noResult',
      'unrated',
    ],
  ])('moves no points when %s', async (_, outcome, state, answered) => {
    const { eu } = server;
    await eu.start('m', ann, bea);
    const { body } = await eu.result('m', { ...outcome, winner: outcome.winner === 'ann' ? ann : null });
    expect(body).toEqual({ state: answered, changes: [] });
    expect(stateOf('m')).toBe(state);
  });

  it('rates a match given up before its game began, which has no replay', async () => {
    const { eu } = server;
    await eu.start('m', ann, bea);
    const { body } = await eu.result('m', { winner: ann, reason: 'left', tick: 0, hash: null });
    expect(body).toMatchObject({ state: 'rated', changes: [{ account: ann }, { account: bea }] });
    expect((await eu.recording('m', gzipped('{}'))).status).toBe(204);
    const { match } = await (await server.call('GET', '/v1/ranked/matches/m')).json();
    expect(match).toMatchObject({ state: 'settled', ending: 'left', tick: 0, winner: ann, recorded: false });
    expect((await server.call('GET', '/v1/ranked/matches/m/replay')).status).toBe(404);
  });

  it('leaves a match to the relay that started it', async () => {
    const { eu, na } = server;
    await eu.start('m', ann, bea);
    const taken = { status: 409, body: { error: 'matchTaken' } };
    expect(await na.start('m', ann, bea)).toMatchObject(taken);
    expect(await na.result('m', { winner: bea })).toMatchObject(taken);
    expect(await na.recording('m', Buffer.from('x'))).toMatchObject(taken);
    expect(stateOf('m')).toBe('running');
  });

  it('refuses what it cannot place, saying whether to try again', async () => {
    const { eu } = server;
    expect((await eu.result('m', { winner: ann })).body).toEqual({ error: 'matchUnknown' });
    expect((await eu.recording('m', Buffer.from('x'))).body).toEqual({ error: 'matchUnknown' });
    expect((await eu.start('m', ann, 'nobody')).body).toEqual({ error: 'accountUnknown' });
    await eu.start('m', ann, bea);
    expect((await eu.result('m', { winner: server.join('Cid') })).body).toEqual({ error: 'badRequest' });
    const before = { at: server.now - DAY_MS, sentAt: server.now };
    expect((await eu.start('early', ann, bea, before)).body).toEqual({ error: 'seasonMissing' });
    server.pass(40 * DAY_MS);
    const old = { at: server.now - 31 * DAY_MS, sentAt: server.now };
    expect((await eu.start('old', ann, bea, old)).body).toEqual({ error: 'matchTooOld' });
    expect(stateOf('old')).toBeUndefined();
  });

  it('takes no match that a player began banned or deleted, but one begun before', async () => {
    const { eu } = server;
    const { players } = server.ranked;
    const told = { at: server.now, sentAt: server.now + HOUR_MS };
    server.pass(HOUR_MS / 2);
    players.setBanned(ann, true);
    const gone = server.join('Cid');
    server.accounts.erase(gone);
    server.pass(HOUR_MS / 2);
    const barred = { status: 409, body: { error: 'playerBarred' } };
    expect(await eu.start('m', ann, bea)).toMatchObject(barred);
    expect(await eu.start('m', gone, bea)).toMatchObject(barred);
    // The relay could not say so at once.
    expect((await eu.start('m', ann, bea, told)).status).toBe(204);
    expect(await eu.result('m', { winner: bea })).toMatchObject({ body: { state: 'rated' } });
  });

  it('puts a match that was told late into the season and the order it was played in', async () => {
    const { eu } = server;
    const wrong = server.now + 5 * DAY_MS;
    server.pass(HOUR_MS);
    server.ranked.seasons.start('Second');
    // The relay's clock runs days ahead, and the link was down for two hours.
    await eu.start('m', ann, bea, { at: wrong, sentAt: wrong + 2 * HOUR_MS });
    await eu.result('m', { winner: ann }, { endedAt: wrong + HOUR_MS / 2, sentAt: wrong + 2 * HOUR_MS });
    expect(server.ranked.matches.byId('m')).toMatchObject({
      season: 1,
      state: 'settled',
      startedAt: server.now - 2 * HOUR_MS,
      endedAt: server.now - HOUR_MS * 1.5,
    });
  });

  it('gives up a match its relay stopped naming, until the relay comes back with the result', async () => {
    const { eu, na } = server;
    await eu.start('kept', ann, bea);
    await eu.start('lost', server.join('Cid'), server.join('Dan'));
    server.pass(MATCH_SILENCE_MS);
    await eu.sync({ live: ['kept'] });
    // Another relay's word is worth nothing here.
    await na.sync({ live: ['lost'] });
    await server.service.sweep();
    expect([stateOf('kept'), stateOf('lost')]).toEqual(['running', 'running']);
    server.pass(1);
    await server.service.sweep();
    expect([stateOf('kept'), stateOf('lost')]).toEqual(['running', 'noResult']);
    server.pass(MATCH_SILENCE_MS + 1);
    await server.service.sweep();
    expect(server.ranked.matches.byId('kept')).toMatchObject({ state: 'noResult', ending: 'server' });

    const endedAt = server.now - 2 * MATCH_SILENCE_MS;
    const { body } = await eu.result('kept', { winner: bea }, { endedAt });
    expect(body).toMatchObject({ state: 'rated' });
    expect(server.ranked.matches.byId('kept')).toMatchObject({ state: 'settled', winner: bea, endedAt });
    expect((await eu.result('kept', { winner: ann })).body).toEqual(body);
  });

  it('keeps what an operator decided from a relay that comes back', async () => {
    await server.eu.start('m', ann, bea);
    server.pass(MATCH_SILENCE_MS + 1);
    await server.service.sweep();
    server.ranked.matches.decide('m', { state: 'noResult', ending: 'operator' }, 'operator');
    expect((await server.eu.result('m', { winner: ann })).body).toEqual({ state: 'unrated', changes: [] });
  });

  it('tells what a match between two is worth to each, and how they stand in the season of the day', async () => {
    const { eu } = server;
    for (const id of ['1', '2']) {
      await eu.start(id, ann, bea);
      await eu.result(id, { winner: ann });
    }
    await eu.start('3', ann, bea);
    await eu.result('3', { reason: 'aborted' });
    const ask = (accounts: readonly string[]) => eu.json('POST', OFFICIAL_ROUTES.stakes, { accounts });
    const { body } = await ask([ann, bea]);
    expect(body).toMatchObject({
      stakes: server.ranked.players.stakes(ann, bea),
      standings: {
        [ann]: { games: 2, won: 2, lost: 0 },
        [bea]: { games: 2, won: 0, lost: 2 },
      },
    });
    const { standings } = parseStakesAnswer(body);
    expect(standings[ann]?.rating).toBeGreaterThan(1500);
    server.pass(HOUR_MS);
    server.ranked.seasons.start('Second');
    const start = { rating: 1500, games: 0, won: 0, lost: 0 };
    expect((await ask([bea])).body).toEqual({ stakes: null, standings: { [bea]: start } });
    expect((await ask([ann, 'nobody'])).body).toEqual({ error: 'accountUnknown' });
  });
});
