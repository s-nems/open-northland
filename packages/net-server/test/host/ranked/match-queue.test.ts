import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  OFFICIAL_MATCH_KEPT_MS,
  type OfficialMatchResult,
  type OfficialMatchStart,
  parseMatchResult,
  parseMatchStart,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiAnswer } from '../../../src/host/ranked/api-client.js';
import { MatchFiles } from '../../../src/host/ranked/match-files.js';
import {
  DELIVERED_KEPT_MS,
  MatchQueue,
  RECORDING_FLUSH_MS,
  RETRY_FIRST_MS,
  RETRY_LONGEST_MS,
} from '../../../src/host/ranked/match-queue.js';
import type { RankedMatch, RankedOutcome, RankedSettlement } from '../../../src/relay/ranked/host.js';
import { SARACEN, VIKING } from '../../support/ranked-host.js';

const START = Date.UTC(2026, 9, 25, 12);
const LINE = '{"kind":"frame"}\n';
const RATED: RankedSettlement = {
  state: 'rated',
  changes: [
    { account: 'ania', before: 1500, after: 1590, bonus: 0, place: 1, placeBefore: null },
    { account: 'bjorn', before: 1500, after: 1410, bonus: 0, place: 2, placeBefore: null },
  ],
};
const WON: RankedOutcome = {
  winner: 'ania',
  reason: 'map',
  tick: 9000,
  review: false,
  recorded: true,
};

/** The parts of a match the queue reads. */
const match = (matchId: string): RankedMatch =>
  ({
    matchId,
    session: { speed: 2 },
    mapId: 'zatoka',
    players: [
      { account: 'ania', name: 'Ania', nick: 'Ania', seat: 0, nation: VIKING },
      { account: 'bjorn', name: 'Bjorn', nick: 'Bjorn', seat: 1, nation: SARACEN },
    ],
  }) as unknown as RankedMatch;

type Sent = { readonly what: string; readonly body: unknown };
const REFUSAL = (remedy: 'later' | 'start' | 'never') => ({ ok: false, remedy, reason: 'no' }) as const;

/** The server as the queue sees it: takes everything, or answers what a test puts in. */
class Server {
  readonly sent: Sent[] = [];
  /** By what is delivered. */
  refusals: Partial<Record<'start' | 'recording' | 'result', ReturnType<typeof REFUSAL>>> = {};
  /** An upload never comes to an end. */
  hangs = false;

  readonly ask = async <T>(
    _method: string,
    path: string,
    body: object,
    parse: (body: unknown) => T,
  ): Promise<ApiAnswer<T>> => {
    const what = path.endsWith('/result') ? 'result' : 'start';
    this.sent.push({ what, body: JSON.parse(JSON.stringify(body)) });
    return this.refusals[what] ?? { ok: true, body: parse(RATED) };
  };

  readonly upload = async (_path: string, file: string): Promise<ApiAnswer<null>> => {
    this.sent.push({ what: 'recording', body: gunzipSync(readFileSync(file)).toString() });
    if (this.hangs) await new Promise(() => undefined);
    return this.refusals.recording ?? { ok: true, body: null };
  };

  get order(): readonly string[] {
    return this.sent.map(({ what }) => what);
  }
}

describe('the queue of ranked matches', () => {
  let dir: string;
  let server: Server;
  let told: [string, RankedSettlement][];
  let events: string[];
  const time = { ms: 0 };
  const queues: MatchQueue[] = [];
  const open = (maxBytes?: number): MatchQueue => {
    const log = (event: string): void => {
      events.push(event);
    };
    const queue = new MatchQueue({
      api: server,
      files: new MatchFiles(dir, log),
      settled: (id, settlement) => told.push([id, settlement]),
      log,
      wallClock: () => START + time.ms,
      ...(maxBytes === undefined ? {} : { maxBytes }),
    });
    queues.push(queue);
    return queue;
  };
  /** Poll at the time that stands until the condition holds. */
  const until = (queue: MatchQueue, condition: () => void): Promise<void> =>
    vi.waitFor(
      () => {
        queue.poll(time.ms);
        condition();
      },
      { interval: 1 },
    );
  const files = (): readonly string[] => readdirSync(dir).sort();
  /** A match that has begun, with one line played. */
  const play = (queue: MatchQueue, id = 'm1'): void => {
    queue.started(match(id));
    queue.record(id, LINE);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'on-ranked-queue-'));
    server = new Server();
    told = [];
    events = [];
    time.ms = 0;
  });
  afterEach(async () => {
    await Promise.all(queues.splice(0).map((queue) => queue.close()));
    rmSync(dir, { recursive: true, force: true });
  });

  it('delivers the start at once and the recording and the result at the end, then says what came of it', async () => {
    const queue = open();
    play(queue);
    await until(queue, () => expect(server.order).toEqual(['start']));
    expect(queue.live()).toEqual(['m1']);
    time.ms = 5000;
    queue.ended(match('m1'), WON);
    await until(queue, () => expect(told).toEqual([['m1', RATED]]));
    const [start, recording, result] = server.sent;
    expect(server.order).toEqual(['start', 'recording', 'result']);
    expect(parseMatchStart(start?.body)).toEqual<OfficialMatchStart>({
      map: 'zatoka',
      speed: 2,
      players: [
        { account: 'ania', seat: 0, nation: VIKING },
        { account: 'bjorn', seat: 1, nation: SARACEN },
      ],
      at: START,
      sentAt: START,
    });
    expect(recording?.body).toBe(LINE);
    expect(parseMatchResult(result?.body)).toEqual<OfficialMatchResult>({
      outcome: WON,
      endedAt: START + 5000,
      sentAt: START + 5000,
    });
    expect(queue.live()).toEqual([]);
  });

  it('tells the players that their points follow while the server is away, with growing pauses between tries', async () => {
    server.refusals = { start: REFUSAL('later') };
    const queue = open();
    play(queue);
    queue.ended(match('m1'), WON);
    await until(queue, () => expect(told).toEqual([['m1', { state: 'pending', changes: [] }]]));
    let gap = 0;
    for (let tries = 2; tries < 6; tries++) {
      const before = time.ms;
      while (server.sent.length < tries) {
        time.ms += RETRY_FIRST_MS / 2;
        queue.poll(time.ms);
        await new Promise((resolve) => setImmediate(resolve));
      }
      expect(time.ms - before).toBeGreaterThan(gap);
      expect(time.ms - before).toBeLessThanOrEqual(RETRY_LONGEST_MS);
      gap = time.ms - before;
    }
    server.refusals = {};
    queue.retryNow();
    await until(queue, () => expect(told.at(-1)).toEqual(['m1', RATED]));
    expect(told).toHaveLength(2);
    expect(server.order.slice(-3)).toEqual(['start', 'recording', 'result']);
  });

  it('says at once that a win is to be checked, and nothing that would take that back', async () => {
    server.refusals = { result: REFUSAL('later') };
    const queue = open();
    play(queue);
    queue.ended(match('m1'), { ...WON, reason: 'absent', review: true });
    const checked = ['m1', { state: 'review', changes: [] }];
    expect(told).toEqual([checked]);
    await until(queue, () => expect(server.order).toContain('result'));
    await new Promise((resolve) => setImmediate(resolve));
    expect(told).toEqual([checked]);
    // Without a winner there is none to take back.
    play(queue, 'cut');
    queue.ended(match('cut'), { ...WON, winner: null, reason: 'server', review: true });
    expect(told).toEqual([checked]);
  });

  it('takes up after a restart what the server had not taken', async () => {
    server.refusals = { result: REFUSAL('later') };
    const first = open();
    play(first);
    first.ended(match('m1'), WON);
    await until(first, () => expect(server.order).toContain('result'));
    await first.close();
    server.sent.length = 0;
    server.refusals = {};
    const second = open();
    expect(second.live()).toEqual(['m1']);
    await until(second, () => expect(told.at(-1)).toEqual(['m1', RATED]));
    expect(server.order).toEqual(['result']);
  });

  it('ends a match its relay died in, with the recording up to the last flush', async () => {
    const died = open();
    play(died);
    await until(died, () => expect(server.order).toEqual(['start']));
    time.ms += RECORDING_FLUSH_MS;
    died.poll(time.ms);
    died.record('m1', 'never flushed');
    const recording = join(dir, 'm1.jsonl.gz');
    await vi.waitFor(() => expect(readFileSync(recording).length).toBeGreaterThan(LINE.length));
    // The process is gone: nobody closes anything, and the next one finds what the disk holds.
    writeFileSync(join(dir, 'no-papers.jsonl.gz'), '');
    const next = open();
    expect(existsSync(join(dir, 'no-papers.jsonl.gz'))).toBe(false);
    expect(next.live()).toEqual(['m1']);
    await until(next, () => expect(server.order.slice(-2)).toEqual(['recording', 'result']));
    expect(server.sent.at(-2)?.body).toBe(LINE);
    expect(parseMatchResult(server.sent.at(-1)?.body).outcome).toMatchObject({
      winner: null,
      reason: 'server',
      recorded: false,
    });
  });

  it('keeps a recording it cannot mend, and delivers its match without it', async () => {
    const died = open();
    play(died);
    await until(died, () => expect(server.order).toEqual(['start']));
    const recording = join(dir, 'm1.jsonl.gz');
    await vi.waitFor(() => expect(existsSync(recording)).toBe(true));
    writeFileSync(recording, LINE);
    const next = open();
    await until(next, () => expect(told).toHaveLength(1));
    next.poll(time.ms);
    expect(events).toContain('ranked recording lost');
    expect(server.order).not.toContain('recording');
    expect(readFileSync(recording).toString()).toBe(LINE);
  });

  it('starts over with a server that has lost the match', async () => {
    const queue = open();
    play(queue);
    await until(queue, () => expect(server.order).toEqual(['start']));
    server.refusals = { result: REFUSAL('start') };
    queue.ended(match('m1'), WON);
    await until(queue, () => expect(server.order).toEqual(['start', 'recording', 'result']));
    server.refusals = {};
    time.ms += RETRY_FIRST_MS;
    await until(queue, () => expect(told.at(-1)).toEqual(['m1', RATED]));
    expect(server.order.slice(3)).toEqual(['start', 'recording', 'result']);
  });

  it('gives up a match the server refuses for good, and goes on with the others', async () => {
    server.refusals = { start: REFUSAL('never') };
    const queue = open();
    play(queue);
    await until(queue, () => expect(events).toContain('ranked match refused'));
    expect(queue.live()).toEqual([]);
    server.refusals = {};
    queue.ended(match('m1'), WON);
    play(queue, 'm2');
    queue.ended(match('m2'), WON);
    await until(queue, () => expect(told).toContainEqual(['m2', RATED]));
    expect(told).toContainEqual(['m1', { state: 'unrated', changes: [] }]);
  });

  it('holds the result back for no recording the server cannot take, and sends that one later', async () => {
    server.refusals = { recording: REFUSAL('later') };
    const queue = open();
    // One to run again waits for its recording at the server, where it blocks neither player.
    play(queue, 'review');
    queue.ended(match('review'), { ...WON, review: true });
    play(queue, 'plain');
    queue.ended(match('plain'), WON);
    await until(queue, () => {
      time.ms += RETRY_FIRST_MS;
      expect(told).toContainEqual(['plain', RATED]);
      expect(told).toContainEqual(['review', RATED]);
    });
    expect(queue.live()).toEqual(['review', 'plain']);
    server.refusals = {};
    await until(queue, () => {
      time.ms += RETRY_LONGEST_MS;
      expect(queue.live()).toEqual([]);
    });
    expect(server.order.slice(-2)).toEqual(['recording', 'recording']);
  });

  it('counts no failed start against the recording', async () => {
    server.refusals = { start: REFUSAL('later') };
    const queue = open();
    play(queue);
    queue.ended(match('m1'), WON);
    await until(queue, () => {
      time.ms += RETRY_LONGEST_MS;
      expect(server.sent.length).toBeGreaterThan(5);
    });
    server.refusals = { recording: REFUSAL('later') };
    await until(queue, () => {
      time.ms += RETRY_LONGEST_MS;
      expect(server.order.filter((what) => what === 'recording')).toHaveLength(2);
    });
    expect(server.order).not.toContain('result');
  });

  it('tells the server of other starts and results while an upload hangs', async () => {
    server.refusals = { result: REFUSAL('later') };
    const queue = open();
    play(queue, 'before');
    queue.ended(match('before'), WON);
    await until(queue, () => expect(server.order).toEqual(['start', 'recording', 'result']));
    server.refusals = {};
    server.hangs = true;
    play(queue, 'hangs');
    queue.ended(match('hangs'), WON);
    await until(queue, () => expect(server.order.slice(3)).toEqual(['start', 'recording']));
    queue.started(match('next'));
    time.ms += RETRY_LONGEST_MS;
    await until(queue, () => expect(server.order.slice(5)).toEqual(['start', 'result']));
    await until(queue, () => expect(told.at(-1)).toEqual(['before', RATED]));
  });

  it('deletes what was delivered a day later, not before', async () => {
    const queue = open();
    play(queue);
    queue.ended(match('m1'), WON);
    await until(queue, () => expect(told).toHaveLength(1));
    time.ms += DELIVERED_KEPT_MS - 1;
    queue.poll(time.ms);
    await until(queue, () => expect(files()).toHaveLength(2));
    time.ms += DELIVERED_KEPT_MS;
    await until(queue, () => expect(files()).toEqual([]));
  });

  it('makes room with what was delivered, and when full still keeps results, without recordings', async () => {
    const queue = open(1);
    play(queue, 'delivered');
    queue.ended(match('delivered'), WON);
    await until(queue, () => expect(told).toHaveLength(1));
    server.refusals = { start: REFUSAL('later') };
    play(queue, 'waits');
    queue.ended(match('waits'), WON);
    await until(queue, () => expect(told).toHaveLength(2));
    expect(events).not.toContain('ranked queue full');
    queue.started(match('third'));
    expect(events).toContain('ranked queue full');
    expect(() => queue.record('third', LINE)).toThrow();
    queue.ended(match('third'), { ...WON, recorded: false });
    await vi.waitFor(() => expect(files()).toEqual(['third.json', 'waits.json', 'waits.jsonl.gz']));
  });

  it('cuts the recordings of running matches when full, sends what they hold and says so', async () => {
    const queue = open(1);
    const noise = `${randomBytes(1024).toString('hex')}\n`;
    play(queue);
    queue.record('m1', noise);
    await until(queue, () => {
      time.ms += RECORDING_FLUSH_MS;
      expect(events).toContain('ranked recording cut');
    });
    expect(() => queue.record('m1', LINE)).toThrow();
    queue.ended(match('m1'), WON);
    await until(queue, () => expect(told).toEqual([['m1', RATED]]));
    expect(server.sent[1]?.body).toBe(`${LINE}${noise}`);
    expect(parseMatchResult(server.sent[2]?.body).outcome).toEqual({ ...WON, recorded: false });
  });

  it('sets aside papers it cannot read, their recording with them, for 30 days', () => {
    writeFileSync(join(dir, 'm1.json'), '{"version":0}');
    writeFileSync(join(dir, 'm1.jsonl.gz'), '');
    for (const name of files()) utimesSync(join(dir, name), new Date(START), new Date(START));
    expect(open().live()).toEqual([]);
    expect(events).toEqual(['ranked match unreadable']);
    time.ms = OFFICIAL_MATCH_KEPT_MS - 1;
    open();
    expect(files()).toEqual(['m1.json.rejected', 'm1.jsonl.gz.rejected']);
    time.ms = OFFICIAL_MATCH_KEPT_MS;
    open();
    expect(files()).toEqual([]);
  });
});
