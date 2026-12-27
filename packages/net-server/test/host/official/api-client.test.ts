import { randomBytes } from 'node:crypto';
import { fstatSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MAX_OFFICIAL_ANSWER_BYTES, OFFICIAL_ROUTES } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficialApi } from '../../../src/host/official/api-client.js';
import { relayKey } from '../../../src/host/official/key.js';
import { AccountsServer } from '../../support/accounts-server.js';

const MS_PER_MINUTE = 60_000;
/** Short enough to wait for in a test, on a connection that never leaves the machine. */
const IMPATIENT = { answerMs: 50, uploadMs: 50 };
/** More than the sockets and streams on the way take in unread. */
const LARGE_RECORDING_BYTES = 8 * 1024 * 1024;
/** Names each open file of this process by its descriptor. */
const OPEN_FILES = '/dev/fd';
const PATIENT = { answerMs: 10_000, uploadMs: 10_000 };

const read = (body: unknown): unknown => {
  if (body === null) throw new Error('expected a body');
  return body;
};

describe('requests to the accounts server', () => {
  let dir: string;
  let server: AccountsServer;
  let api: OfficialApi;
  const open = (patience = PATIENT): OfficialApi => {
    const key = relayKey(dir);
    server.relayKey = key.publicKey;
    return new OfficialApi({ api: server.url, id: 'eu' }, key.privateKey, Date.now, patience);
  };
  const post = (to = api) => to.ask('POST', OFFICIAL_ROUTES.result('m1'), { some: 'body' }, read);

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'on-ranked-api-'));
    server = await new AccountsServer().up();
    api = open();
  });
  afterEach(async () => {
    api.close();
    await server.down();
    rmSync(dir, { recursive: true, force: true });
  });

  it('are signed with the relay’s key, a recording sent as its file stands', async () => {
    server.result = { state: 'unrated' };
    expect(await post()).toEqual({ ok: true, body: { state: 'unrated' } });
    const file = join(dir, 'recording.gz');
    const recording = gzipSync('a game');
    writeFileSync(file, recording);
    expect(await api.upload(OFFICIAL_ROUTES.recording('m1'), file)).toEqual({ ok: true, body: null });
    expect(server.requests.at(-1)?.body.equals(recording)).toBe(true);

    server.relayKey = relayKey(join(dir, 'another')).publicKey;
    expect(await post()).toEqual({ ok: false, remedy: 'later', reason: 'relayRefused' });
  });

  it('learn the server’s clock from its answers, a refusal for the wrong time included', async () => {
    server.aheadMs = 10 * MS_PER_MINUTE;
    expect(await post()).toMatchObject({ ok: false, reason: 'clockOff' });
    expect(await post()).toMatchObject({ ok: true });
    expect(Math.abs(api.serverNow() - Date.now() - server.aheadMs)).toBeLessThan(MS_PER_MINUTE);
  });

  it('learn nothing of the clock from a recording that took minutes', async () => {
    const time = { ms: Date.now() };
    const slow = await new AccountsServer(() => time.ms).up();
    const { privateKey } = relayKey(dir);
    const timed = new OfficialApi({ api: slow.url, id: 'eu' }, privateKey, () => time.ms, PATIENT);
    slow.canned = () => {
      time.ms += 4 * MS_PER_MINUTE;
      return { status: 204, body: '' };
    };
    writeFileSync(join(dir, 'recording.gz'), 'a game');
    try {
      expect(await timed.upload(OFFICIAL_ROUTES.recording('m1'), join(dir, 'recording.gz'))).toMatchObject({
        ok: true,
      });
      expect(timed.serverNow()).toBe(time.ms);
    } finally {
      await slow.down();
    }
  });

  it.each([
    ['a refusal for good', 400, '{"error":"badRequest"}', 'never'],
    ['a match it was not told of', 404, '{"error":"matchUnknown"}', 'start'],
    ['a refusal of no known name', 418, '{"error":"teapot"}', 'later'],
    ['the page of a proxy before it', 502, '<html>Bad gateway</html>', 'later'],
    ['an answer that is no JSON', 200, '<html>Welcome</html>', 'later'],
    ['an answer without an end', 200, '"'.padEnd(MAX_OFFICIAL_ANSWER_BYTES + 1, 'x'), 'later'],
  ])('answer with what to do about %s', async (_what, status, body, remedy) => {
    server.canned = () => ({ status, body });
    expect(await post()).toMatchObject({ ok: false, remedy });
  });

  it('count as taken by the server’s own answer alone, not by a page some proxy gives', async () => {
    const file = join(dir, 'recording.gz');
    writeFileSync(file, 'a game');
    const start = () => api.ask('PUT', OFFICIAL_ROUTES.match('m1'), {}, () => null);
    const upload = () => api.upload(OFFICIAL_ROUTES.recording('m1'), file);
    for (const put of [start, upload]) expect(await put()).toEqual({ ok: true, body: null });
    server.canned = () => ({ status: 200, body: '<html>Back soon</html>' });
    for (const put of [start, upload]) expect(await put()).toMatchObject({ ok: false, remedy: 'later' });
    server.canned = () => ({ status: 202, body: '{"some":"body"}' });
    expect(await post()).toMatchObject({ ok: false, remedy: 'later' });
  });

  it('follow no redirect', async () => {
    const elsewhere = await new AccountsServer().up();
    try {
      server.canned = () => ({ status: 307, body: '', headers: { location: elsewhere.url } });
      expect(await post()).toMatchObject({ ok: false, remedy: 'later' });
      expect(elsewhere.requests).toEqual([]);
    } finally {
      await elsewhere.down();
    }
  });

  it('close the recording they did not send to its end', async () => {
    const file = join(dir, 'recording.gz');
    writeFileSync(file, randomBytes(LARGE_RECORDING_BYTES));
    const { ino } = statSync(file);
    const holding = () =>
      readdirSync(OPEN_FILES).filter((fd) => {
        try {
          return fstatSync(Number(fd)).ino === ino;
        } catch {
          return false;
        }
      });
    server.canned = () => ({ status: 401, body: '{"error":"relayRefused"}' });
    const upload = () => api.upload(OFFICIAL_ROUTES.recording('m1'), file);
    expect(await upload()).toMatchObject({ ok: false });
    await server.down();
    expect(await upload()).toMatchObject({ ok: false });
    await vi.waitFor(() => expect(holding()).toEqual([]), { timeout: 2000 });
  });

  it('end as failures when nobody answers, answers too late or the relay stops', async () => {
    server.canned = () => 'hang';
    const impatient = open(IMPATIENT);
    expect(await post(impatient)).toMatchObject({ ok: false, reason: expect.stringMatching(/no answer/) });
    const underWay = post();
    api.close();
    expect(await underWay).toMatchObject({ ok: false });
    await server.down();
    expect(await post(impatient)).toMatchObject({ ok: false, reason: expect.stringMatching(/ECONNREFUSED/) });
    expect(await impatient.upload('/nowhere', join(dir, 'no such file'))).toMatchObject({ ok: false });
  });
});
