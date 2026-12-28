import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { OFFICIAL_ROUTES } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  gzipped,
  type RankedServer,
  type RankedServerOptions,
  recordingOf,
  startRankedServer,
} from '../../support/ranked-server.js';

describe('the recordings of matches', () => {
  let server: RankedServer;
  let ann: string;
  let bea: string;
  const open = async (options: RankedServerOptions = {}) => {
    server = await startRankedServer(options);
    server.ranked.seasons.start('First');
    ann = server.join('Ann');
    bea = server.join('Bea');
  };
  beforeEach(() => open());
  afterEach(() => server.close());

  const stored = () => readdir(join(server.dir, 'recordings'));
  const whole = (id: string): string =>
    recordingOf(id, [{ seat: 0, nick: 'Ann', account: ann }], (writer) => {
      writer.chat({ from: 'Ann', text: 'hello', at: 1, tick: null });
      writer.finish({ at: 9, tick: 3, hash: '0123abcd', outcome: { winner: ann, review: true } });
    });

  it('stores one as it came and gives it to nobody, its own players included', async () => {
    const bytes = gzipped(whole('m'));
    await server.eu.start('m', ann, bea);
    expect((await server.eu.recording('m', bytes)).status).toBe(204);
    expect(await readFile(join(server.dir, 'recordings', 'm.jsonl.gz'))).toEqual(bytes);
    const asked = await server.call('GET', OFFICIAL_ROUTES.recording('m'), undefined, server.signIn(ann));
    expect(asked.status).toBe(401);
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
    // Not over the wire, where this request would race the short limit too.
    server.start('m', ann, bea);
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
  });
});
