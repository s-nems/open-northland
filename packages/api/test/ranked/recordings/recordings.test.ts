import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  OFFICIAL_ROUTES,
  parseRecording,
  type Recording,
  type RecordingWriter,
  SYNC_DOMAINS,
  type WireDigest,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  gzipped,
  type RankedServer,
  type RankedServerOptions,
  type RecordingPlayer,
  recordingOf,
  startRankedServer,
} from '../../support/ranked-server.js';

const REPLAY = (id: string) => `/v1/ranked/matches/${id}/replay`;

describe('the recordings of matches', () => {
  let server: RankedServer;
  let ann: string;
  let bea: string;
  let players: readonly RecordingPlayer[];
  const open = async (options: RankedServerOptions = {}) => {
    server = await startRankedServer(options);
    server.ranked.seasons.start('First');
    ann = server.join('Ann');
    bea = server.join('Bea');
    players = [
      { seat: 0, nick: 'Ann2', flag: 'PL', account: ann },
      { seat: 1, nick: 'Bea', flag: 'DE', account: bea },
    ];
  };
  beforeEach(() => open());
  afterEach(() => server.close());

  const stored = () => readdir(join(server.dir, 'recordings'));
  const order = (seat: number, tick: number) => ({
    tick,
    commands: [
      { envelope: { v: 2, origin: 'player' as const, player: seat, command: { kind: 'move' } }, sequence: 0 },
    ],
  });
  const chatter = (writer: RecordingWriter): void => {
    writer.chat({ from: 'Ann2', flag: 'PL', text: 'hello', at: 1, tick: null });
    writer.frame(order(0, 1));
    writer.wait({ for: [{ nick: 'Bea', reason: 'gone' }], at: 2, tick: 2 });
    writer.chat({ from: 'Bea', flag: 'DE', text: 'hi Ann2', at: 3, tick: 2 });
    writer.frame(order(1, 2));
    writer.pause({ paused: true, by: 'Ann2', at: 4, tick: 3 });
    writer.frame(order(1, 3));
  };
  const finish = (writer: RecordingWriter): void =>
    writer.finish({ at: 9, tick: 3, hash: '0123abcd', outcome: { winner: ann, review: true } });
  const whole = (id: string): string =>
    recordingOf(id, players, (writer) => {
      chatter(writer);
      finish(writer);
    });
  const upload = async (id: string, text = whole(id)): Promise<void> => {
    await server.eu.start(id, ann, bea);
    expect((await server.eu.recording(id, gzipped(text))).status).toBe(204);
  };
  /** Reads the public replay as the game does. */
  const replay = async (id: string): Promise<Recording> => {
    const response = await server.call('GET', REPLAY(id));
    expect(response.status).toBe(200);
    const text = gunzipSync(Buffer.from(await response.arrayBuffer())).toString();
    return parseRecording(
      text,
      () =>
        ({
          seats: players.map(({ seat }) => ({ player: seat, mode: 'human' })),
        }) as unknown as Recording['header']['session'],
    );
  };
  const said = ({ entries }: Recording) =>
    entries.flatMap((entry) => (entry.kind === 'chat' ? [[entry.from, entry.text]] : []));

  it('stores one as it came and gives it to everybody under the names of today', async () => {
    const text = whole('m');
    await upload('m', text);
    expect((await server.call('GET', '/v1/ranked/matches/m').then((r) => r.json())).match.recorded).toBe(
      true,
    );
    server.accounts.rename(ann, 'Agnes');
    const shown = await replay('m');
    expect(shown.header.players).toEqual([
      { seat: 0, nick: 'Agnes', flag: 'PL', account: ann },
      { seat: 1, nick: 'Bea', flag: 'DE', account: bea },
    ]);
    expect(said(shown)).toEqual([
      ['Agnes', 'hello'],
      ['Bea', 'hi Ann2'],
    ]);
    expect(shown.entries.map(({ kind }) => kind)).toEqual([
      'chat',
      'frame',
      'wait',
      'chat',
      'frame',
      'pause',
      'frame',
    ]);
    expect(shown.entries).toContainEqual({ kind: 'pause', paused: true, by: 'Agnes', at: 4, tick: 3 });
    // What the relay thought of the match stays inside.
    expect(shown.footer).toMatchObject({ tick: 3, hash: '0123abcd', outcome: null });
    const [file = ''] = (await stored()).filter((name) => name.endsWith('.gz'));
    expect(gunzipSync(await readFile(join(server.dir, 'recordings', file))).toString()).toBe(text);
  });

  it('keeps what the relay held against the players to the operator', async () => {
    const digest = Object.fromEntries(SYNC_DOMAINS.map((domain) => [domain, 1])) as WireDigest;
    const seen = { of: 2, at: 5, tick: 4 };
    const text = recordingOf('m', players, (writer) => {
      chatter(writer);
      writer.evidence({
        kind: 'divergence',
        reference: { seat: 0, digest },
        other: { seat: 1, digest },
        ...seen,
      });
      writer.evidence({ kind: 'copy', from: 0, to: 1, state: 'sent', ...seen });
      writer.evidence({ kind: 'report', seat: 1, hash: '0123abcd', winner: 1, by: 'map', ...seen });
      writer.evidence({ kind: 'fault', seat: 1, what: 'reportRefuted', ...seen });
      finish(writer);
    });
    await upload('m', text);
    const shown = await replay('m');
    await upload('without', whole('without'));
    expect(shown.entries).toEqual((await replay('without')).entries);
  });

  it('leaves out a hidden chat, and the words, name and flag of a deleted account', async () => {
    await upload('m');
    server.accounts.erase(bea);
    const shown = await replay('m');
    expect(said(shown)).toEqual([['Ann', 'hello']]);
    expect(shown.header.players[1]).toEqual({ seat: 1, nick: '?2', account: bea });
    expect(shown.entries).toContainEqual({
      kind: 'wait',
      for: [{ nick: '?2', reason: 'gone' }],
      at: 2,
      tick: 2,
    });
    expect(JSON.stringify(shown)).not.toContain('Bea');
    server.ranked.matches.hideChat('m', true);
    expect(said(await replay('m'))).toEqual([]);
    server.ranked.matches.hideChat('m', false);
    expect(said(await replay('m'))).toHaveLength(1);
  });

  it('lets a cache keep the replay while nothing in it changes', async () => {
    await upload('m');
    const first = await server.call('GET', REPLAY('m'));
    await first.arrayBuffer();
    expect(first.headers.get('access-control-allow-origin')).toBe('*');
    const etag = first.headers.get('etag') ?? '';
    const again = () => fetch(`${server.url}${REPLAY('m')}`, { headers: { 'if-none-match': etag } });
    expect((await again()).status).toBe(304);
    server.accounts.rename(ann, 'Agnes');
    const renamed = await again();
    await renamed.arrayBuffer();
    expect(renamed.status).toBe(200);
  });

  it('reads a long recording whose frames and lines fall anywhere among the pieces', async () => {
    const frames = 20_000;
    const text = recordingOf('m', players, (writer) => {
      for (let tick = 1; tick <= frames; tick += 1) {
        writer.frame(order(tick % 2, tick));
        if (tick % 97 === 0) writer.chat({ from: 'Bea', text: `łąka ${tick}`, at: tick, tick });
      }
      writer.finish({ at: 9, tick: frames, hash: null, outcome: null });
    });
    await upload('m', text);
    const { entries, footer } = await replay('m');
    expect(entries.filter(({ kind }) => kind === 'frame')).toHaveLength(frames);
    expect(entries.filter(({ kind }) => kind === 'chat')).toHaveLength(Math.floor(frames / 97));
    expect(footer?.tick).toBe(frames);
  });

  it('gives a recording cut short with its relay up to where it ends, half a chat line left out', async () => {
    const text = recordingOf('m', players, chatter);
    const cut = text.slice(0, text.indexOf('hi Ann2') + 2);
    await server.eu.start('m', ann, bea);
    const bytes = gzipped(cut);
    // Without the last bytes of the gzip, as a relay that died leaves it.
    await server.eu.recording('m', bytes.subarray(0, bytes.length - 8));
    const shown = await replay('m');
    expect(shown.footer).toBeNull();
    expect(said(shown)).toEqual([['Ann', 'hello']]);
  });

  it.each([
    ['without its header', () => '{"kind":"frame","tick":1}\n'],
    ['of another match', () => whole('other')],
    [
      'with a line that may name a player in a way nobody here knows',
      () =>
        recordingOf('m', players, () => undefined).concat('{"kind":"whisper","from":"Bea","text":"psst"}\n'),
    ],
  ])('breaks off a recording %s', async (_, text) => {
    await upload('m', text());
    await expect(
      server.call('GET', REPLAY('m')).then((response) => response.arrayBuffer()),
    ).rejects.toThrow();
    // The client hears of it first.
    await expect
      .poll(() => server.logged.at(-1))
      .toMatchObject({ event: 'replay not sent', fields: { match: 'm' } });
  });

  it('answers 404 for a match without a recording and for no match', async () => {
    await server.eu.start('m', ann, bea);
    for (const id of ['m', 'none']) expect((await server.call('GET', REPLAY(id))).status).toBe(404);
  });

  it('keeps the first recording of a match and none that arrives damaged or half', async () => {
    await server.eu.start('m', ann, bea);
    const bytes = gzipped(whole('m'));
    const altered = Buffer.from(bytes);
    altered[20] = (altered[20] ?? 0) ^ 1;
    expect((await server.eu.recording('m', bytes, { bytes: altered })).body).toEqual({
      error: 'bodyDamaged',
    });
    expect(server.ranked.matches.byId('m')?.recording).toBeNull();
    expect((await server.eu.recording('m', bytes)).status).toBe(204);
    const { sha256 } = server.ranked.matches.byId('m')?.recording ?? expect.fail();
    expect((await server.eu.recording('m', gzipped('another'))).status).toBe(204);
    expect(server.ranked.matches.byId('m')?.recording?.sha256).toBe(sha256);
    expect(await stored()).toEqual(['.tmp', 'm.jsonl.gz']);
    expect(await readdir(join(server.dir, 'recordings', '.tmp'))).toEqual([]);
  });

  it('refuses a recording over the limit by its announced length', async () => {
    await server.eu.start('m', ann, bea);
    const sent = await server.eu.recording('m', Buffer.alloc(64 * 1024 * 1024 + 1));
    expect(sent).toMatchObject({ status: 413, body: { error: 'bodyTooLarge' } });
  });

  it('writes nothing of a stranger', async () => {
    await server.eu.start('m', ann, bea);
    const status = await new Promise((resolve, reject) => {
      const request = httpRequest(
        `${server.url}/v1/relay/matches/m/recording`,
        { method: 'PUT', headers: { 'content-length': 1000 } },
        (response) => {
          resolve(response.statusCode);
          response.resume();
          request.destroy();
        },
      );
      request.on('error', reject);
      request.write('a part');
    });
    expect(status).toBe(401);
    expect(await stored()).toEqual(['.tmp']);
  });

  it('waits for a slow recording longer than for any other body', async () => {
    await server.close();
    await open({ requestTimeoutMs: 100 });
    await server.eu.start('m', ann, bea);
    const bytes = gzipped(whole('m'));
    /** Sends the last byte long after the rest. */
    const slowly = (method: string, path: string, headers: Record<string, string>) =>
      new Promise<number | undefined>((resolve, reject) => {
        const length = { 'content-length': bytes.length };
        const request = httpRequest(`${server.url}${path}`, { method, headers: { ...headers, ...length } });
        request.on('response', (response) => {
          resolve(response.statusCode);
          response.resume();
        });
        request.on('error', reject);
        request.write(bytes.subarray(0, -1));
        setTimeout(() => request.end(bytes.subarray(-1)), 400);
      });
    await expect(slowly('POST', '/v1/auth/login', { 'content-type': 'application/json' })).rejects.toThrow();
    const path = OFFICIAL_ROUTES.recording('m');
    expect(await slowly('PUT', path, server.eu.signed('PUT', path, bytes))).toBe(204);
  });

  it('gives no other path the time a recording gets', async () => {
    await server.close();
    await open({ requestTimeoutMs: 100 });
    // Answered at once, but the body never ends: the server has to close the connection.
    await new Promise<void>((resolve) => {
      const request = httpRequest(`${server.url}/elsewhere/recording`, {
        method: 'PUT',
        headers: { 'content-length': 1000 },
      });
      request.on('response', (response) => response.resume());
      request.on('error', () => undefined);
      request.on('socket', (socket) => socket.once('close', () => resolve()));
      request.write('a part');
    });
  });

  it('drops the oldest recordings past the limit an operator sets, but never one still needed', async () => {
    await server.close();
    const size = 10_000;
    await open({ maxRecordingsBytes: 2.5 * size });
    // Bytes that do not shrink, so each recording is as large as the next.
    const bytes = () => randomBytes(size);
    for (const [index, id] of ['held', 'first', 'second', 'third'].entries()) {
      await server.eu.start(id, ann, bea);
      await server.eu.recording(id, bytes());
      const review = index === 0;
      await server.eu.result(id, { winner: ann, review });
      server.pass(1000);
    }
    const kept = () =>
      server.ranked.matches.list({}, 10).flatMap(({ id, recording }) => (recording ? [id] : []));
    expect(kept()).toEqual(['third', 'held']);
    expect(await stored()).toEqual(['.tmp', 'held.jsonl.gz', 'third.jsonl.gz']);
    expect(server.service.health().recordings).toEqual({
      count: 2,
      bytes: 2 * size,
      maxBytes: 2.5 * size,
      full: false,
    });
    expect((await server.call('GET', REPLAY('first'))).status).toBe(404);
  });

  it('bounds what one client downloads at once and over time', async () => {
    await upload('m');
    const from = (address: string) =>
      fetch(`${server.url}${REPLAY('m')}`, { headers: { 'x-forwarded-for': address } });
    let allowed = 0;
    for (; allowed < 100; allowed += 1) {
      const response = await from('203.0.113.1');
      await response.arrayBuffer();
      if (response.status === 429) {
        expect(response.headers.get('retry-after')).toMatch(/^\d+$/);
        break;
      }
    }
    expect(allowed).toBe(60);
    const crowd = await Promise.all(Array.from({ length: 6 }, () => from('203.0.113.2')));
    expect(crowd.map(({ status }) => status).sort()).toEqual([200, 200, 503, 503, 503, 503]);
    await Promise.all(crowd.map((response) => response.arrayBuffer()));
  });
});
