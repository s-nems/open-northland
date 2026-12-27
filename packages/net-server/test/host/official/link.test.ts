import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  parseMatchResult,
  parseRecording,
  type RecordedSession,
  type RoomSummary,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { relayKey } from '../../../src/host/official/key.js';
import { type OfficialLink, openOfficialLink } from '../../../src/host/official/link.js';
import { startRelayHost } from '../../../src/host/ws-host.js';
import { HALL_ARRIVAL_MS } from '../../../src/relay/hall/board.js';
import { AccountsServer } from '../../support/accounts-server.js';
import { STAGE_EPOCH_MS, stage, TOKEN_C } from '../../support/message-stage.js';
import { FakeOfficialHost, standing } from '../../support/official-host.js';
import { pairedRoom, rankedView, readyBoth, refusal, report, sendSetup } from '../../support/ranked-room.js';

/** A relay with its real link, over HTTP to an accounts server that checks every request. */

const LOADED = { kind: 'loaded', tick: 0, world: 0 } as const;
const POLL_MS = 100;

describe('an official relay', () => {
  let dir: string;
  let server: AccountsServer;
  let link: OfficialLink;

  const relayStage = () => {
    const host = Object.assign(new FakeOfficialHost(), link.host, {
      ticket: (who: string) => server.ticket(standing(who)),
    });
    const entryTicket = (nick: string): string => server.entryTicket(standing(nick));
    return { ...stage(false, undefined, { official: host, hallSaid: link.hallSaid }, entryTicket), host };
  };
  let s: ReturnType<typeof relayStage>;

  /** Let the relay's time pass poll by poll until the condition holds. */
  const until = (condition: () => void): Promise<void> =>
    vi.waitFor(
      () => {
        s.advance(POLL_MS);
        link.poll();
        condition();
      },
      { interval: 1 },
    );

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'on-ranked-link-'));
    server = await new AccountsServer(() => STAGE_EPOCH_MS + s.now()).up();
    server.relayKey = relayKey(dir).publicKey;
    link = openOfficialLink(
      { api: server.url, id: 'eu', dir, publicUrl: null },
      () => s.relay,
      () => undefined,
      // The stage, which needs the link, is not there yet when the link first asks for the time.
      { now: () => s.now(), wallClock: () => STAGE_EPOCH_MS + (s?.now() ?? 0) },
    );
    s = relayStage();
    await until(() => expect(link.host.reachable()).toBe(true));
  });
  afterEach(async () => {
    await link.close();
    await server.down();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Ania and Bjorn, who play on a picked map; `begin` starts their match. */
  const pair = () => {
    const room = pairedRoom({ mapId: 'zatoka' }, s);
    const begin = (): void => {
      readyBoth(room.a, room.b);
      for (const peer of [room.a, room.b]) sendSetup(peer);
    };
    return { ...room, begin };
  };

  it('plays a match for two accounts and tells its players what it did to their points', async () => {
    const { a, b, begin } = pair();
    await until(() => expect(rankedView(a).stakes?.['account-ania']).toEqual({ win: 12, loss: 9 }));
    begin();
    for (const peer of [a, b]) peer.send(LOADED);
    await until(() => expect(server.syncs.at(-1)?.live).toHaveLength(1));
    const matchId = server.syncs.at(-1)?.live[0] ?? '';
    server.result = {
      state: 'rated',
      changes: [
        { account: 'account-ania', before: 1500, after: 1410, bonus: 0, place: 2, placeBefore: null },
        { account: 'account-bjorn', before: 1500, after: 1590, bonus: 0, place: 1, placeBefore: null },
      ],
    };
    a.send({ kind: 'resign' });
    const told = () => server.requests.filter(({ path }) => path.includes(matchId));
    await until(() =>
      expect(told().map(({ path }) => path)).toEqual([
        `/v1/relay/matches/${matchId}`,
        `/v1/relay/matches/${matchId}/result`,
        `/v1/relay/matches/${matchId}/recording`,
      ]),
    );
    expect(b.last('rankedResult')).toMatchObject({ matchId, state: 'rated' });
    const [, result, recording] = told();
    const { outcome } = parseMatchResult(JSON.parse(result?.body.toString() ?? ''));
    expect(outcome).toMatchObject({ winner: 'account-bjorn', reason: 'resigned', recorded: true });
    const text = gunzipSync(recording?.body ?? '').toString();
    const { header, footer } = parseRecording(text, (session) => session as RecordedSession);
    expect(header.match).toBe(matchId);
    expect(footer?.outcome).toMatchObject({ winner: outcome.winner, reason: outcome.reason });
  });

  it('goes on with a match while the accounts server is away, takes no new one, and delivers when it is back', async () => {
    const { a, b, begin } = pair();
    begin();
    await server.down();
    await until(() => expect(link.host.reachable()).toBe(false));
    const c = s.introduce(TOKEN_C, 'Celina');
    c.send({ kind: 'createRankedRoom', name: 'x', ticket: 'a.b' });
    expect(refusal(c)).toEqual({ code: 'rankedUnreachable' });
    expect(rankedView(a).phase).toBe('playing');
    a.send({ kind: 'resign' });
    await until(() => expect(b.last('rankedResult')).toMatchObject({ state: 'pending' }));
    await server.up();
    await until(() => expect(b.last('rankedResult')).toMatchObject({ state: 'unrated' }));
    expect(link.host.reachable()).toBe(true);
  });

  it('asks again what a match is worth once the accounts server is back', async () => {
    await server.down();
    const { a } = pair();
    await until(() => expect(link.host.reachable()).toBe(false));
    expect(rankedView(a).stakes).toBeNull();
    await server.up();
    await until(() => expect(rankedView(a).stakes?.['account-ania']).toEqual({ win: 12, loss: 9 }));
  });

  it('is named to the players as the accounts server knows it', () => {
    expect(s.introduce(TOKEN_C, 'Celina').last('welcome')).toMatchObject({ relay: 'eu' });
  });

  it('shares its rooms and its hall with the other relays', async () => {
    const { a, roomId } = pairedRoom({}, s);
    await until(() => expect(server.syncs.at(-1)?.rooms.map(({ id }) => id)).toEqual([roomId]));
    const c = s.introduce(TOKEN_C, 'Celina');
    s.advance(HALL_ARRIVAL_MS);
    c.send({ kind: 'hallChat', text: 'hej' });
    const told = () => server.syncs.flatMap(({ chat }) => chat.map(({ text }) => text));
    await until(() => expect(told()).toEqual(['hej']));
    // A server that started again gets it once more, and no other relay a second line of it.
    server.sync = { ...server.sync, run: 'run-2' };
    await until(() => expect(told()).toEqual(['hej', 'hej']));
    const ids = server.syncs.flatMap(({ chat }) => chat.map(({ id }) => id));
    expect(new Set(ids).size).toBe(1);
    const room = server.syncs.at(-1)?.rooms[0] as RoomSummary;
    server.sync = {
      ...server.sync,
      rooms: [{ relay: 'ap', url: 'wss://ap.example.org/', room }],
      chat: [{ id: 'l1', from: 'Mei', text: 'hello', at: STAGE_EPOCH_MS + s.now(), relay: 'ap' }],
    };
    await until(() => expect(c.last('hallChat')).toMatchObject({ from: 'Mei', relay: 'ap' }));
    await until(() => expect(c.last('rooms')?.remote?.map(({ relay }) => relay)).toEqual(['ap']));
    expect(a.of('hallChat')).toEqual([]);
  });

  it('learns from the accounts server that an account in its hall is gone', async () => {
    const { a, b } = pairedRoom({}, s);
    a.send({ kind: 'leaveRoom' });
    b.send({ kind: 'leaveRoom' });
    a.send({ kind: 'hallChat', text: 'hej' });
    await until(() => expect(server.syncs.at(-1)?.accounts).toContain('account-ania'));
    server.sync = { ...server.sync, names: [{ account: 'account-ania', name: null }] };
    await until(() => expect(b.last('hallChatHistory')?.lines).toMatchObject([{ from: null, text: 'hej' }]));
    await until(() => expect(server.syncs.at(-1)?.accounts).toEqual(['account-bjorn']));
  });

  it('runs inside the relay host, which leaves nothing open when it stops', async () => {
    server.relayKey = null;
    // The host reads the real clock, not the stage's.
    server.aheadMs = Date.now() - STAGE_EPOCH_MS - s.now();
    const before = server.syncs.length;
    const host = await startRelayHost({
      port: 0,
      host: '127.0.0.1',
      official: { api: server.url, id: 'na', dir: join(dir, 'host') },
    });
    try {
      await vi.waitFor(() => expect(server.syncs.length).toBeGreaterThan(before));
    } finally {
      await host.close();
    }
    const after = server.syncs.length;
    s.advance(POLL_MS);
    expect(server.syncs).toHaveLength(after);
  });

  it('shows the points of a new season in a room opened in the old one', async () => {
    server.standing = { ...server.standing, rating: 1700, games: 9, won: 9 };
    const { a } = pairedRoom({}, s);
    await until(() => expect(rankedView(a).players).toMatchObject([{ rating: 1700 }, { rating: 1700 }]));
    server.standing = { rating: 1500, games: 0, won: 0, lost: 0 };
    server.sync = { ...server.sync, season: { id: 2, name: 'Second' } };
    await until(() => expect(rankedView(a).players).toMatchObject([{ rating: 1500 }, { rating: 1500 }]));
  });

  it('follows the settings of the day in its open rooms', async () => {
    const { a, b } = pairedRoom({}, s);
    const { settings } = server.sync;
    if (settings === null) throw new Error('no settings');
    server.sync = { ...server.sync, settings: { ...settings, vetoes: 0 } };
    await until(() => expect(rankedView(a).vetoes).toBe(0));
    server.sync = { ...server.sync, settings: { ...settings, vetoes: 0, accepting: false } };
    await until(() => expect(link.host.settings()?.accepting).toBe(false));
    for (const peer of [a, b]) report(peer);
    readyBoth(a);
    expect(refusal(a)).toEqual({ code: 'rankedClosed' });
  });
});
