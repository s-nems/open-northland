import {
  type HallChatLine,
  MAX_HALL_CHAT_LINES,
  type OfficialRoom,
  type OfficialSyncAnswer,
  parseSyncAnswer,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RELAY_AWAY_MS } from '../../../src/ranked/link/exchange.js';
import type { LinkAnswer } from '../../support/ranked-server.js';
import { type RankedServer, startRankedServer } from '../../support/ranked-server.js';

const heard = ({ body }: LinkAnswer): OfficialSyncAnswer => parseSyncAnswer(body);
const line = (text: string): HallChatLine => ({ from: 'Ann', text, at: 5 });
const room = (id: string): OfficialRoom => ({
  id,
  name: 'Evening',
  state: 'lobby',
  members: ['Ann'],
  seats: 2,
  world: { kind: 'map', mapId: 'first' },
  locked: false,
  playedMs: null,
  ranked: { choice: { kind: 'random' }, mapId: null, rating: 1500, account: 'ann' },
});

describe('what a sync brings', () => {
  let server: RankedServer;
  beforeEach(async () => {
    server = await startRankedServer();
  });
  afterEach(() => server.close());

  it('gives the season and the settings, and neither before a season', async () => {
    const { eu } = server;
    expect(heard(await eu.sync())).toMatchObject({ settings: null, season: null });
    server.ranked.seasons.start('First');
    server.settings = {
      ...(server.settings ?? expect.fail('no settings')),
      closesAt: '2030-01-02T00:00:00Z',
      pool: [
        { map: 'first', pairs: [[0, 1]] },
        { map: 'second', pairs: [[0, 1]], peaceMinutes: 45 },
        { map: 'third', pairs: [[0, 1]] },
      ],
    };
    const { settings, season } = heard(await eu.sync());
    expect(season).toEqual({ id: 1, name: 'First' });
    expect(settings).toMatchObject({ closesAt: Date.UTC(2030, 0, 2), vetoMs: 30_000 });
    expect(settings?.pool.map(({ mapId, peace }) => [mapId, peace])).toEqual([
      ['first', 60],
      ['second', 45],
      ['third', 60],
    ]);
  });

  it('shows each relay the rooms of the others while they speak', async () => {
    const { eu, na } = server;
    await eu.sync({ rooms: [room('r1'), room('r2')] });
    expect(heard(await na.sync({ rooms: [room('n1')] })).rooms).toEqual([
      { relay: 'eu', url: 'wss://eu.example', room: room('r1') },
      { relay: 'eu', url: 'wss://eu.example', room: room('r2') },
    ]);
    expect(heard(await eu.sync({ rooms: [room('r2')] })).rooms.map(({ relay }) => relay)).toEqual(['na']);
    expect(heard(await na.sync()).rooms).toHaveLength(1);
    server.pass(RELAY_AWAY_MS + 1);
    expect(heard(await na.sync()).rooms).toEqual([]);
  });

  it('carries each hall line to the other relays once, however often a sync is sent', async () => {
    const { eu, na } = server;
    const { cursor } = heard(await na.sync());
    await eu.sync({ chat: [line('one'), line('two')], seq: 0 });
    // The answer was lost, and another line was said meanwhile.
    await eu.sync({ chat: [line('one'), line('two'), line('three')], seq: 0 });
    const first = heard(await na.sync({ cursor }));
    expect(first.chat).toEqual(
      [line('one'), line('two'), line('three')].map((said) => ({ ...said, relay: 'eu' })),
    );
    expect(heard(await na.sync({ cursor: first.cursor })).chat).toEqual([]);
    expect(heard(await eu.sync()).chat).toEqual([]);
    // The relay starts again and counts from nothing.
    await eu.sync({ boot: 'eu-again', chat: [line('back')], seq: 0 });
    expect(heard(await na.sync({ cursor: first.cursor })).chat.map(({ text }) => text)).toEqual(['back']);
  });

  it('gives what it keeps to a relay that knows nothing, or the lines of another run of the server', async () => {
    const { eu, na } = server;
    await eu.sync({ chat: [line('one')] });
    for (const cursor of [null, 'older.40', 'nonsense']) {
      expect(heard(await na.sync({ cursor })).chat).toHaveLength(1);
    }
  });

  it('bounds the lines it keeps and what one relay may add', async () => {
    const { eu, na } = server;
    const flood = Array.from({ length: 50 }, (_, index) => line(`${index}`));
    for (let sync = 0; sync < 4; sync += 1) await eu.sync({ chat: flood });
    expect(heard(await na.sync()).chat.length).toBeLessThan(4 * flood.length);
    for (let minute = 0; minute < 10; minute += 1) {
      server.pass(60_000);
      await eu.sync({ chat: flood });
    }
    expect(heard(await na.sync()).chat).toHaveLength(MAX_HALL_CHAT_LINES);
  });
});
