import {
  MAX_HALL_CHAT_LINES,
  MAX_SYNC_CHAT_LINES,
  type OfficialChatLine,
  type OfficialSyncAnswer,
  parseSyncAnswer,
  type RoomSummary,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RELAY_AWAY_MS } from '../../../src/ranked/link/exchange.js';
import type { LinkAnswer } from '../../support/ranked-server.js';
import { type RankedServer, startRankedServer } from '../../support/ranked-server.js';

const heard = ({ body }: LinkAnswer): OfficialSyncAnswer => parseSyncAnswer(body);
const line = (text: string, at = 5): OfficialChatLine => ({ id: `id-${text}`, from: 'Ann', text, at });
const room = (id: string): RoomSummary => ({
  id,
  name: 'Evening',
  state: 'lobby',
  members: ['Ann'],
  seats: 2,
  world: { kind: 'map', mapId: 'first' },
  locked: false,
  playedMs: null,
  ranked: { choice: { kind: 'veto' }, speed: 3, rating: 1500, account: 'ann' },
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
    expect(settings).toMatchObject({ closesAt: Date.UTC(2030, 0, 2), vetoes: 1, speeds: [3, 2] });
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

  it('lets the clocks of rooms run on between two syncs of their relay', async () => {
    const { eu, na } = server;
    await eu.sync({ rooms: [{ ...room('r1'), state: 'running', playedMs: 1000 }, room('r2')] });
    server.pass(9000);
    expect(heard(await na.sync()).rooms.map((remote) => remote.room.playedMs)).toEqual([10_000, null]);
  });

  it('shows each relay the players of the others once, and again only when they changed', async () => {
    const { eu, na } = server;
    const ann = { nick: 'Ann', flag: 'PL', account: server.join('Ann'), room: 'r1' };
    const gone = [
      { nick: 'Cid', at: 5 },
      { nick: 'Bea', at: 9, account: server.join('Bea') },
    ];
    await eu.sync({ players: { revision: 'one', online: [ann], recent: gone } });
    const here = { revision: 'here', online: [], recent: [{ nick: 'Cid', at: 7 }] };
    const { players } = heard(await na.sync({ players: here }));
    expect(players).toEqual({
      revision: expect.any(String),
      online: [{ ...ann, relay: 'eu' }],
      recent: [...gone].reverse(),
    });
    const playersHeard = players?.revision ?? null;
    // Said unchanged, they are the ones told last.
    await eu.sync({ players: null });
    expect(heard(await na.sync({ playersHeard })).players).toBeNull();
    expect(heard(await na.sync()).players).toEqual(players);
    await eu.sync({ players: { revision: 'two', online: [], recent: gone } });
    expect(heard(await na.sync({ playersHeard })).players?.online).toEqual([]);
    server.pass(RELAY_AWAY_MS + 1);
    expect(heard(await na.sync({ playersHeard })).players).toMatchObject({ online: [], recent: [] });
    // It was cut off, and still knows what it told last.
    await eu.sync({ players: null });
    expect(heard(await na.sync({ playersHeard })).players?.recent).toHaveLength(2);
  });

  it('says which players of a relay it has, so that one overtaken by an older sync of its own can tell', async () => {
    const { eu, na } = server;
    const [older, newer] = [
      { revision: 'older', online: [{ nick: 'Ann', room: null }], recent: [] },
      { revision: 'newer', online: [], recent: [] },
    ];
    expect(heard(await eu.sync({ players: null })).playersHeard).toBeNull();
    expect(heard(await eu.sync({ players: newer })).playersHeard).toBe('newer');
    // Given up by the relay long before, it was still on its way.
    await eu.sync({ players: older });
    expect(heard(await eu.sync({ players: null })).playersHeard).toBe('older');
    expect(heard(await eu.sync({ players: newer })).playersHeard).toBe('newer');
    expect(heard(await na.sync()).players?.online).toEqual([]);
  });

  it('says for a while after its start which relays it has yet to hear', async () => {
    const { eu, na } = server;
    expect(heard(await eu.sync())).toMatchObject({ unheard: ['na'], rooms: [] });
    // A relay that told an earlier run of its players does not name them here at first.
    await na.sync({ players: null, rooms: [room('r1')] });
    expect(heard(await eu.sync())).toMatchObject({ unheard: ['na'], rooms: [] });
    await na.sync({ rooms: [room('r1')] });
    expect(heard(await eu.sync())).toMatchObject({ unheard: [], rooms: [{ relay: 'na' }] });
  });

  it('takes a relay for away that it did not hear long after its start', async () => {
    server.pass(RELAY_AWAY_MS + 1);
    expect(heard(await server.eu.sync()).unheard).toEqual([]);
  });

  it('shows in the health report how long a relay is silent, one never heard since the start of the server', async () => {
    server.pass(20_000);
    await server.eu.sync();
    server.pass(70_000);
    expect(server.service.health().relays).toEqual([
      { id: 'eu', heard: true, silentSeconds: 70 },
      { id: 'na', heard: false, silentSeconds: 90 },
    ]);
  });

  it('carries each hall line to the other relays once, however often a sync is sent', async () => {
    const { eu, na } = server;
    const { cursor } = heard(await na.sync());
    await eu.sync({ chat: [line('one'), line('two')] });
    // The answer was lost, and another line was said meanwhile.
    await eu.sync({ chat: [line('one'), line('two'), line('three')] });
    const first = heard(await na.sync({ cursor }));
    expect(first.chat).toEqual(
      [line('one'), line('two'), line('three')].map((said) => ({ ...said, relay: 'eu' })),
    );
    expect(heard(await na.sync({ cursor: first.cursor })).chat).toEqual([]);
    expect(heard(await eu.sync()).chat).toEqual([]);
    // The relay started again and brings all that it kept.
    await eu.sync({ chat: [line('one', 6), line('two'), line('three'), line('back')] });
    expect(heard(await na.sync({ cursor: first.cursor })).chat.map(({ text }) => text)).toEqual(['back']);
  });

  it('gives lines by when they were said, though the relays bring theirs one after the other', async () => {
    const { eu, na } = server;
    await na.sync({ chat: [line('second', 20), line('fourth', 40)] });
    await na.sync({ chat: [line('third', 30)] });
    await eu.sync({ chat: [line('first', 10)] });
    const [told, back] = [heard(await eu.sync()), heard(await na.sync())];
    expect(told.chat.map(({ text }) => text)).toEqual(['second', 'third', 'fourth']);
    expect(back.chat.map(({ text }) => text)).toEqual(['first']);
    expect(told.run).toBe(back.run);
  });

  it('gives what it keeps to a relay that knows nothing, or the lines of another run of the server', async () => {
    const { eu, na } = server;
    await eu.sync({ chat: [line('one')] });
    for (const cursor of [null, 'older.40', 'nonsense']) {
      expect(heard(await na.sync({ cursor })).chat).toHaveLength(1);
    }
  });

  it('tells what accounts are called today, and gives every line under that name', async () => {
    const { eu, na, accounts } = server;
    const [ann, bea] = [server.join('Ann'), server.join('Beatrice')];
    const of = (text: string, from: string, account: string) => ({ ...line(text), from, account });
    const nick = { ...line('nick'), from: 'Beatrice' };
    await eu.sync({ chat: [of('one', 'ann', ann), of('two', 'Beatrice', bea), nick] });
    accounts.rename(ann, 'Celia');
    accounts.erase(bea);
    const { chat, names, cursor } = heard(await na.sync({ accounts: [ann, bea, 'nobody'] }));
    expect(chat).toEqual([
      { ...of('one', 'Celia', ann), relay: 'eu' },
      { id: 'id-two', from: null, text: 'two', at: 5, relay: 'eu' },
      { ...nick, relay: 'eu' },
    ]);
    expect(names).toEqual([
      { account: ann, name: 'Celia' },
      { account: bea, name: null },
    ]);
    // The speaker of the third one proved an account since.
    await eu.sync({ chat: [{ ...nick, account: bea }] });
    expect(heard(await na.sync({ cursor })).chat).toEqual([
      { id: 'id-nick', from: null, text: 'nick', at: 5, relay: 'eu' },
    ]);
    // A sync from before that comes only now does not take the account from it.
    const { cursor: known } = heard(await na.sync());
    await eu.sync({ chat: [nick] });
    expect(heard(await na.sync({ cursor: known })).chat).toEqual([]);
  });

  it('bounds the lines it keeps and what one relay may add', async () => {
    const { eu, na } = server;
    const bring = async (from: number, count: number): Promise<void> => {
      for (let at = from; at < from + count; at += MAX_SYNC_CHAT_LINES) {
        await eu.sync({
          chat: Array.from({ length: MAX_SYNC_CHAT_LINES }, (_, i) => line(`${at + i}`, at + i)),
        });
      }
    };
    const texts = async () => heard(await na.sync()).chat.map(({ text }) => Number(text));
    // All that a relay kept comes at once after a restart of the server.
    await bring(0, MAX_HALL_CHAT_LINES);
    expect(await texts()).toHaveLength(MAX_HALL_CHAT_LINES);
    const flood = 10 * MAX_HALL_CHAT_LINES;
    await bring(MAX_HALL_CHAT_LINES, flood);
    const kept = await texts();
    expect(kept).toHaveLength(MAX_HALL_CHAT_LINES);
    expect(kept.at(-1)).toBeLessThan(flood);
    server.pass(60_000);
    await bring(2 * flood, MAX_SYNC_CHAT_LINES);
    expect((await texts()).at(-1)).toBe(2 * flood + MAX_SYNC_CHAT_LINES - 1);
  });
});
