import {
  RANKED_PAGE,
  RankedConfigAnswer,
  RankedLadderAnswer,
  RankedMatchAnswer,
  RankedMatchesAnswer,
  RankedProfileAnswer,
  RankedSeasonsAnswer,
} from '@open-northland/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicReads } from '../../src/http/public-reads.js';
import { RANKED_PREFIX } from '../../src/ranked/ranked.js';
import { rankedReads } from '../../src/ranked/reads.js';
import { type ApiServer, startApiServer } from '../../src/server.js';
import { DataStore } from '../../src/store.js';
import { DAY_MS, type RankedWorld, rankedWorld } from '../support/ranked-fixture.js';

const NOT_MODIFIED = 304;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const RATE_LIMITED = 429;
const READS = 40;
const EU = { id: 'eu', region: 'eu', url: 'wss://eu.example', publicKey: 'a key' } as const;

describe('ranked reads', () => {
  let world: RankedWorld;
  let server: ApiServer;
  let ids: Record<'ann' | 'bea' | 'cid', string>;
  const ask = (path: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${server.port}/v1/ranked/${path}`, init);
  const read = async <T>(schema: { parse(raw: unknown): T }, path: string): Promise<T> =>
    schema.parse(await (await ask(path)).json());

  beforeEach(async () => {
    world = rankedWorld();
    ids = { ann: world.join('Ann'), bea: world.join('Bea'), cid: world.join('Cid') };
    const reads = new PublicReads({
      prefix: RANKED_PREFIX,
      reads: rankedReads(world.ranked, [EU]),
      maxAgeSeconds: 10,
      budget: { name: 'reads', amount: READS, windowMs: 60_000 },
      trustForwardedFor: true,
      steadyNow: () => 0,
    });
    server = await startApiServer({ port: 0, host: '127.0.0.1', store: new DataStore('unused'), reads });
  });
  afterEach(async () => {
    await server.close();
    world.database.close();
  });

  it('answers with nothing before the first season instead of failing', async () => {
    expect(await read(RankedConfigAnswer, 'config')).toMatchObject({ open: false, season: null });
    expect(await read(RankedSeasonsAnswer, 'seasons')).toEqual({ seasons: [] });
    expect(await read(RankedLadderAnswer, 'ladder')).toMatchObject({ season: null, rows: [] });
    expect(await read(RankedProfileAnswer, `players/${ids.ann}`)).toMatchObject({
      player: { name: 'Ann' },
      season: null,
      standing: null,
    });
  });

  it('tells everybody the settings but not what only the operator needs', async () => {
    world.ranked.seasons.start('First');
    const { open, season, settings, relays } = await read(RankedConfigAnswer, 'config');
    expect({ open, season }).toMatchObject({ open: true, season: { name: 'First', state: 'running' } });
    expect(settings).toMatchObject({ vetoes: 1, peaceMinutes: 60 });
    expect(Object.keys(settings ?? {})).not.toContain('notices');
    expect(relays).toEqual([{ id: 'eu', url: 'wss://eu.example' }]);
  });

  it('filters the ladder by region and by a loosely spelled name, keeping everybody their place', async () => {
    const { seasons, players } = world.ranked;
    seasons.start('First');
    world.play('1', ids.ann, ids.bea, 1);
    world.play('2', ids.cid, ids.bea, 2);
    players.setRegion(1, ids.bea, 'na');
    players.setRegion(1, ids.bea, 'ap');
    const names = async (query: string) =>
      (await read(RankedLadderAnswer, `ladder?${query}`)).rows.map(({ player, place }) => [
        player.name,
        place,
      ]);
    expect(await names('')).toEqual([
      ['Ann', 1],
      ['Cid', 2],
      ['Bea', 3],
    ]);
    expect(await names('region=ap')).toEqual([['Bea', 3]]);
    expect(await names('region=na')).toEqual([]);
    expect(await names('q=B%C3%89')).toEqual([['Bea', 3]]);
    expect(await names('offset=2')).toEqual([['Bea', 3]]);
  });

  it('lays a page around a player deep in the table', async () => {
    world.ranked.seasons.start('First');
    const total = 2 * RANKED_PAGE;
    for (let pair = 0; pair < RANKED_PAGE; pair += 1) {
      world.play(`m${pair}`, world.join(`Winner ${pair}`), world.join(`Loser ${pair}`), pair / 100);
    }
    const page = await read(RankedLadderAnswer, `ladder?q=Loser&around=${ids.ann}`);
    expect(page).toMatchObject({ total: RANKED_PAGE, offset: 0 });
    const { rows } = await read(RankedLadderAnswer, `ladder?offset=${total - 1}`);
    const last = rows[0]?.player.id;
    const around = await read(RankedLadderAnswer, `ladder?around=${last}`);
    expect(around).toMatchObject({ total, offset: total - 1 - RANKED_PAGE / 2 });
    expect(around.rows.at(-1)?.player.id).toBe(last);
  });

  it('shows a profile: standing, chart, matches, badges and the record against the viewer', async () => {
    const { seasons } = world.ranked;
    seasons.start('First');
    world.play('1', ids.ann, ids.bea, 1);
    world.play('2', ids.bea, ids.ann, 2);
    world.play('3', ids.ann, ids.cid, 3);
    seasons.start('Second');
    world.start('4', ids.ann, ids.bea);
    world.end('4', { state: 'aborted', leftBy: ids.ann });
    const profile = await read(RankedProfileAnswer, `players/${ids.ann}?season=1&viewer=${ids.bea}`);
    expect(profile).toMatchObject({
      player: { id: ids.ann, name: 'Ann', banned: false },
      standing: { place: 1, won: 2, lost: 1 },
      earlyExits: 0,
      matches: { total: 3 },
      against: { won: 1, lost: 1 },
      badges: [{ season: 1, name: 'First', place: 1 }],
      seasons: [{ season: 1, name: 'First', place: 1, won: 2, lost: 1 }],
    });
    expect(profile.history.map(({ rating }) => rating)).toEqual(
      profile.matches.matches.map(({ players }) => players.find(({ id }) => id === ids.ann)?.after).reverse(),
    );
    const now = await read(RankedProfileAnswer, `players/${ids.ann}`);
    expect(now).toMatchObject({ season: { id: 2 }, standing: null, earlyExits: 1, against: null });
    expect(now.matches.matches[0]).toMatchObject({ state: 'aborted', leftBy: ids.ann });
    world.ranked.matches.void('4');
    expect((await read(RankedMatchAnswer, 'matches/4')).match).toMatchObject({
      state: 'voided',
      leftBy: null,
    });
  });

  it('gives badges only once nothing of the season is pending', async () => {
    const { seasons, matches } = world.ranked;
    seasons.start('First');
    world.play('1', ids.ann, ids.bea, 1);
    world.start('2', ids.bea, ids.cid);
    world.now += DAY_MS;
    seasons.start('Second');
    const badges = async () => (await read(RankedProfileAnswer, `players/${ids.ann}`)).badges;
    expect(await badges()).toEqual([]);
    expect((await read(RankedSeasonsAnswer, 'seasons')).seasons[1]?.state).toBe('closing');
    matches.void('2');
    expect(await badges()).toHaveLength(1);
  });

  it('keeps the matches and points of a deleted account without its name', async () => {
    world.ranked.seasons.start('First');
    world.play('1', ids.bea, ids.ann, 1);
    const before = await read(RankedProfileAnswer, `players/${ids.ann}`);
    world.accounts.erase(ids.bea);
    const after = await read(RankedProfileAnswer, `players/${ids.ann}`);
    expect(after.standing).toEqual(before.standing);
    expect(after.matches.matches[0]?.players.map(({ name }) => name)).toEqual([null, 'Ann']);
    const { rows } = await read(RankedLadderAnswer, 'ladder');
    expect(rows.map(({ player }) => player.name)).toEqual([null, 'Ann']);
    expect((await read(RankedLadderAnswer, 'ladder?q=Bea')).rows).toEqual([]);
    expect((await read(RankedProfileAnswer, `players/${ids.bea}`)).player.name).toBeNull();
  });

  it('lists matches, the latest first, and keeps a claimed win in review to itself', async () => {
    world.ranked.seasons.start('First');
    world.play('1', ids.ann, ids.bea, 1);
    world.play('2', ids.bea, ids.cid, 2);
    world.now += DAY_MS;
    world.start('3', ids.ann, ids.cid);
    world.end('3', { state: 'review', winner: ids.ann, ending: 'map' });
    const listed = async (query: string) =>
      (await read(RankedMatchesAnswer, `matches?${query}`)).matches.map(({ id }) => id);
    expect(await listed('')).toEqual(['3', '2', '1']);
    expect(await listed(`player=${ids.ann}&season=1`)).toEqual(['3', '1']);
    expect(await listed('offset=1')).toEqual(['2', '1']);
    expect((await read(RankedMatchAnswer, 'matches/3')).match).toMatchObject({
      state: 'review',
      winner: null,
      ending: null,
      recorded: false,
    });
  });

  it('answers a page past the end from the count alone', async () => {
    world.ranked.seasons.start('First');
    world.play('m', ids.ann, ids.bea, 1);
    const all = vi.spyOn(world.database, 'all');
    expect(await read(RankedMatchesAnswer, 'matches?offset=999999999')).toMatchObject({
      total: 1,
      matches: [],
    });
    expect(await read(RankedLadderAnswer, 'ladder?offset=999999999')).toMatchObject({ total: 2, rows: [] });
    expect(all.mock.calls.filter(([sql]) => sql.includes('OFFSET'))).toEqual([]);
  });

  it('gives each client a budget of its own', async () => {
    const from = (address: string) => ask('seasons', { headers: { 'x-forwarded-for': address } });
    for (let asked = 0; asked < READS; asked += 1) expect((await from('198.51.100.1')).ok).toBe(true);
    const refused = await from('198.51.100.1');
    expect(refused.status).toBe(RATE_LIMITED);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await from('198.51.100.2')).ok).toBe(true);
  });

  it('answers every origin, revalidates by ETag and refuses with a code', async () => {
    const first = await ask('seasons', { headers: { origin: 'https://elsewhere.example' } });
    expect(first.headers.get('access-control-allow-origin')).toBe('*');
    expect(first.headers.get('cache-control')).toMatch(/^public, max-age=\d+$/);
    const etag = first.headers.get('etag') ?? '';
    expect((await ask('seasons', { headers: { 'if-none-match': etag } })).status).toBe(NOT_MODIFIED);
    for (const [path, status, error] of [
      ['ladder?season=first', BAD_REQUEST, 'badRequest'],
      ['ladder?region=moon', BAD_REQUEST, 'badRequest'],
      ['ladder?season=9', NOT_FOUND, 'notFound'],
      ['players/0000000000000000', NOT_FOUND, 'notFound'],
      ['matches/none', NOT_FOUND, 'notFound'],
      ['nothing', NOT_FOUND, 'notFound'],
    ] as const) {
      const refused = await ask(path);
      expect([path, refused.status, await refused.json()]).toEqual([path, status, { error }]);
      expect(refused.headers.get('cache-control')).toBe('no-store');
    }
  });
});
