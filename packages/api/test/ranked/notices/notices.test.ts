import type { RoomSummary } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NoticeLanguage } from '../../../src/ranked/notices/texts.js';
import { SETTINGS } from '../../support/ranked-fixture.js';
import { type RankedServer, startRankedServer } from '../../support/ranked-server.js';

const HOOK = 'https://chat.example/hook/secret';

describe('notices', () => {
  let server: RankedServer;
  let ann: string;
  let bea: string;
  let sent: { readonly url: string; readonly body: { readonly content: string } }[];
  let answer: () => Promise<Response>;
  const said = async (): Promise<string[]> => {
    await server.service.notices?.idle();
    return sent.map(({ body }) => body.content);
  };
  const open = async (language: NoticeLanguage) => {
    sent = [];
    answer = async () => new Response(null, { status: 204 });
    server = await startRankedServer({
      notices: { url: HOOK, language },
      fetch: async (url, init) => {
        sent.push({ url, body: JSON.parse(init.body ?? '') });
        return answer();
      },
    });
    server.settings = { ...SETTINGS, notices: ['waiting', 'started', 'ended', 'leader', 'season'] };
    ann = server.join('Ann_A');
    bea = server.join('Bea');
  };
  const openEnglish = () => open('en');
  beforeEach(openEnglish);
  afterEach(() => server.close());

  const room = (id: string, account: string, more: Partial<RoomSummary> = {}): RoomSummary => ({
    id,
    name: 'Evening',
    state: 'lobby',
    members: ['Ann'],
    seats: 2,
    world: { kind: 'map', mapId: 'first' },
    locked: false,
    playedMs: null,
    ranked: { choice: { kind: 'veto' }, mapId: null, speed: 2, rating: 1500, account },
    ...more,
  });

  it('tells a match from its start to its points, once however often the relay repeats itself', async () => {
    server.ranked.seasons.start('First');
    const { eu } = server;
    for (let time = 0; time < 2; time += 1) {
      await eu.start('m', ann, bea);
      await eu.result('m', { winner: ann, reason: 'resigned' });
    }
    expect(await said()).toEqual([
      'Ranked match: **Ann\\_A** (1500) - **Bea** (1500), map: Bogata kotlina.',
      '**Ann\\_A** wins: **Ann\\_A** - **Bea**, map: Bogata kotlina. **Ann\\_A** 1500 → 1607 (place 1), **Bea** 1500 → 1393 (place 2).',
      '**Ann\\_A** now leads the ranking with 1607 points.',
    ]);
    expect(sent[0]).toMatchObject({ url: HOOK, body: { allowed_mentions: { parse: [] } } });
  });

  it('says that a match has no result or waits for a check', async () => {
    server.ranked.seasons.start('First');
    await server.eu.start('1', ann, bea);
    await server.eu.result('1', { reason: 'aborted' });
    await server.eu.start('2', ann, bea);
    await server.eu.result('2', { winner: ann, review: true });
    const lines = await said();
    expect(lines[1]).toMatch(/^No result: /);
    expect(lines[3]).toMatch(/is being checked/);
    expect(lines).toHaveLength(4);
  });

  it('announces a player who has waited a while in a room open to all, not each of their rooms', async () => {
    server.ranked.seasons.start('First');
    const sync = (...rooms: RoomSummary[]) => server.eu.sync({ rooms });
    const locked = room('locked', bea, { locked: true });
    const full = room('full', bea, { members: ['Bea', 'Cid'] });
    const { ranked: _, ...ordinary } = room('ordinary', bea);
    await sync(room('1', ann), locked, full, ordinary);
    expect(await said()).toEqual([]);
    server.pass(20_000);
    await sync(room('1', ann), locked, full, ordinary);
    await sync(room('1', ann), locked, full, ordinary);
    expect(await said()).toEqual([
      '**Ann\\_A** (1500) is waiting for an opponent in a ranked game. Server: eu, map: by veto, speed: ×2.',
    ]);
    await sync(room('2', ann));
    server.pass(20_000);
    await sync(room('2', ann));
    expect(await said()).toHaveLength(1);
  });

  it('tells of a season that began and who was best in the one before', async () => {
    server.ranked.seasons.start('First');
    await server.service.sweep();
    server.play('m', ann, bea, 1);
    server.ranked.seasons.start('Second');
    await server.service.sweep();
    await server.service.sweep();
    expect(await said()).toEqual([
      'The season **First** has begun.',
      'The season **Second** has begun. The best of **First**: 1. **Ann\\_A** (1607), 2. **Bea** (1393).',
    ]);
  });

  it('sends only the events the settings name, in the language set', async () => {
    await server.close();
    await open('pl');
    server.settings = { ...SETTINGS, notices: ['ended'] };
    server.ranked.seasons.start('First');
    await server.eu.start('m', ann, bea);
    await server.eu.result('m', { winner: ann });
    const [ended = '', ...rest] = await said();
    expect(ended).toMatch(/^Wygrywa \*\*Ann\\_A\*\*: .*\(miejsce 1\)/);
    expect(rest).toEqual([]);
  });

  it('drops what cannot be sent, keeps the address out of the log and the relay unbothered', async () => {
    server.ranked.seasons.start('First');
    answer = async () => new Response('no', { status: 500 });
    expect((await server.eu.start('1', ann, bea)).status).toBe(204);
    await said();
    answer = async () => {
      throw new Error('gone');
    };
    expect((await server.eu.result('1', { winner: ann })).status).toBe(200);
    await said();
    const failures = server.logged.filter(({ event }) => event === 'notice not sent');
    expect(failures.map(({ fields }) => fields?.error)).toEqual(['answered 500', 'gone', 'gone']);
    expect(JSON.stringify(server.logged)).not.toContain('secret');
  });
});
