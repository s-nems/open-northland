import type { OfficialOutcome } from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlayedAgain, RerunJob, RerunReport } from '../../../src/ranked/rerun/report.js';
import type { RerunRunner } from '../../../src/ranked/rerun/runner.js';
import { HOUR_MS, type RankedWorld, rankedWorld } from '../../support/ranked-fixture.js';
import {
  gzipped,
  type RankedServer,
  type RankedServerOptions,
  recordingOf,
  startRankedServer,
} from '../../support/ranked-server.js';

const TICK = 9000;
const HASH = '0123abcd';
const MINUTE_MS = 60_000;

/** Runs whose end is in the test's hands. */
class HeldRunner implements RerunRunner {
  /** The matches run so far. */
  readonly ran: string[] = [];
  running = 0;
  most = 0;
  private answer: ((report: RerunReport) => void) | null = null;

  run({ match }: Omit<RerunJob, 'memoryMb'>): Promise<RerunReport> {
    this.ran.push(match);
    this.most = Math.max(this.most, ++this.running);
    return new Promise((resolve) => {
      this.answer = (report) => {
        this.running--;
        this.answer = null;
        resolve(report);
      };
    });
  }

  /** Ends the run going on; does nothing without one. */
  end(report: RerunReport): void {
    this.answer?.(report);
  }

  stop(): void {
    this.end({ kind: 'stopped' });
  }
}

/** A run in which the seat won, null for nobody. */
const wonBy = (winner: number | null): PlayedAgain => ({
  kind: 'played',
  tick: TICK,
  hash: HASH,
  ending: { tick: TICK, winner, cause: 'defeat' },
  failure: null,
  footer: { tick: TICK, hash: HASH },
  standings: [],
  strange: null,
  memoryMb: 1,
});

describe('running matches again', () => {
  let world: RankedWorld;
  let runner: HeldRunner;
  let server: RankedServer;
  let ann: string;
  let bea: string;
  const open = async (options: RankedServerOptions = {}) => {
    runner = new HeldRunner();
    server = await startRankedServer({ world, rerunner: runner, ...options });
  };
  const matchOf = (id: string) => server.ranked.matches.byId(id);
  const rerunOf = (id: string) => server.ranked.reruns.of(id);
  const points = () => matchOf('m')?.players.map(({ change }) => Math.round(change?.after ?? 0));
  const upload = (id: string) => server.eu.recording(id, gzipped(recordingOf(id, [], () => undefined)));
  /** A match the relay has a word and a recording of; Ann sits on seat 0. */
  const play = async (id: string, outcome: Partial<OfficialOutcome>) => {
    await server.eu.start(id, ann, bea);
    await server.eu.result(id, outcome);
    await upload(id);
  };
  /** Ends the run going on and waits for the next one to begin, or for none to be left. */
  const end = async (report: RerunReport) => {
    const ran = runner.ran.length;
    runner.end(report);
    await expect.poll(() => runner.running === 0 || runner.ran.length > ran).toBe(true);
    if (runner.running === 0) await server.service.quiet.idle();
  };
  /** The server's regular look, until a run goes on or there is nothing left to do. */
  const sweep = async () => {
    await server.service.sweep();
    let idle = false;
    void server.service.quiet.idle().then(() => {
      idle = true;
    });
    await expect.poll(() => idle || runner.running > 0).toBe(true);
  };
  beforeEach(async () => {
    world = rankedWorld();
    await open();
    world.ranked.seasons.start('First');
    ann = world.join('Ann');
    bea = world.join('Bea');
  });
  afterEach(async () => {
    await server.close();
    world.database.close();
  });

  it('settles a match in review as soon as its recording is there, whichever came first', async () => {
    await play('m', { winner: ann, review: true });
    expect(runner.ran).toEqual(['m']);
    await end(wonBy(1));
    expect(matchOf('m')).toMatchObject({ state: 'settled', winner: bea, ending: 'defeat', tick: TICK });
    expect(points()).toEqual([1499, 1601]);
    expect(rerunOf('m')).toMatchObject({ result: 'decided', beganAt: null });

    await server.eu.start('n', ann, bea);
    await upload('n');
    expect(runner.ran).toEqual(['m']);
    await server.eu.result('n', { reason: 'review', review: true });
    expect(runner.ran).toEqual(['m', 'n']);
    await end(wonBy(null));
    expect(matchOf('n')).toMatchObject({ state: 'noResult', winner: null });
  });

  it('never runs two at once', async () => {
    for (const id of ['a', 'b', 'c']) await play(id, { winner: ann, review: true });
    await sweep();
    expect(runner.ran).toEqual(['a']);
    for (let run = 0; run < 3; run++) await end(wonBy(0));
    expect(runner.ran).toEqual(['a', 'b', 'c']);
    expect(runner.most).toBe(1);
  });

  it('leaves a match in review with the reason when the re-run cannot tell', async () => {
    await play('m', { winner: ann, review: true });
    await end({ kind: 'unfinished', note: 'it ran out of memory' });
    expect(matchOf('m')?.state).toBe('review');
    expect(rerunOf('m')).toMatchObject({ result: 'unfinished', note: 'it ran out of memory' });
    await play('n', { winner: ann, review: true });
    await end({ ...wonBy(0), hash: 'ffffffff' });
    expect(rerunOf('n')).toMatchObject({ result: 'undecided' });
    await sweep();
    expect(runner.ran).toEqual(['m', 'n']);
    expect(server.service.health()).toMatchObject({ review: 2, forOperator: 2 });
  });

  it('takes the points of a player who broke the match off with a world of his own', async () => {
    await play('m', { reason: 'review', review: true });
    const well = {
      seat: 0,
      wrong: 0,
      astraySince: null,
      misledAt: null,
      differedOn: null,
      unusedCopy: null,
      fault: null,
    };
    await end({
      ...wonBy(null),
      ending: null,
      footer: { tick: TICK, hash: null },
      standings: [well, { ...well, seat: 1, wrong: 1, astraySince: 400 }],
    });
    expect(points()).toEqual([1601, 1499]);
    expect(rerunOf('m')).toMatchObject({
      result: 'decided',
      note: expect.stringMatching(/seat 1 was not in/),
    });
    const { match } = await (await server.call('GET', '/v1/ranked/matches/m')).json();
    expect(match).toMatchObject({ state: 'settled', winner: ann, ending: null });
  });

  it('tries again later when the content did not come', async () => {
    await play('m', { winner: ann, review: true });
    await end({ kind: 'later', note: 'the host is down' });
    expect(server.service.health()).toMatchObject({ review: 1, forOperator: 0 });
    await sweep();
    expect(runner.ran).toEqual(['m']);
    server.pass(15 * MINUTE_MS);
    await sweep();
    expect(runner.ran).toEqual(['m', 'm']);
    await end(wonBy(0));
    expect(matchOf('m')?.state).toBe('settled');
  });

  it('checks each settled match once, at night, and moves no points of one that ended otherwise', async () => {
    await play('m', { winner: ann, reason: 'defeat' });
    await play('n', { winner: ann, reason: 'resigned' });
    await play('never came about', { reason: 'aborted' });
    await play('given up while it loaded', { winner: ann, reason: 'left', tick: 0 });
    await sweep();
    expect(runner.ran).toEqual([]);
    server.pass(HOUR_MS);
    await sweep();
    expect(runner.ran).toEqual(['m']);
    const before = points();
    await end(wonBy(1));
    expect(matchOf('m')).toMatchObject({ state: 'review', winner: ann });
    expect(points()).toEqual(before);
    expect(rerunOf('m')).toMatchObject({
      result: 'disputed',
      note: expect.stringContaining('seat 1 won by defeat'),
    });
    expect(runner.ran).toEqual(['m', 'n']);
    await end({ ...wonBy(0), ending: null, footer: { tick: TICK, hash: null } });
    expect(matchOf('n')).toMatchObject({ state: 'settled', ending: 'resigned' });
    expect(rerunOf('n')?.result).toBe('agreed');
    server.pass(HOUR_MS);
    await sweep();
    expect(runner.ran).toEqual(['m', 'n']);
    expect(server.service.health()).toMatchObject({ review: 1, forOperator: 1 });
  });

  it('stops checking when the night is over', async () => {
    for (const id of ['a', 'b']) await play(id, { winner: ann });
    server.pass(4.5 * HOUR_MS);
    await sweep();
    server.pass(HOUR_MS);
    await end(wonBy(0));
    expect(runner.ran).toEqual(['a']);
  });

  it('runs what the operator asks for at any hour, and leaves what the operator decided', async () => {
    await play('m', { winner: ann });
    server.ranked.matches.decide('m', { state: 'settled', winner: ann, ending: 'operator' }, 'operator');
    server.ranked.reruns.ask('m');
    await sweep();
    await end(wonBy(1));
    expect(matchOf('m')).toMatchObject({ state: 'settled', winner: ann, ending: 'operator' });
    expect(rerunOf('m')).toMatchObject({ result: 'noted', askedAt: null });
    server.pass(HOUR_MS);
    await sweep();
    expect(runner.ran).toEqual(['m']);
  });

  it('keeps to what the operator decided while the match ran again', async () => {
    await play('m', { winner: ann, review: true });
    server.ranked.matches.void('m');
    await end(wonBy(0));
    expect(matchOf('m')?.state).toBe('voided');
  });

  it('starts anew what a closing server stopped, but not what a server went down with', async () => {
    await play('m', { winner: ann, review: true });
    await server.close();
    await open();
    expect(runner.ran).toEqual(['m']);
    await server.close();
    world.ranked.reruns.begin('m');
    await open();
    expect(runner.ran).toEqual([]);
    expect(rerunOf('m')).toMatchObject({ result: 'unfinished', beganAt: null });
  });

  it('tells the operator of a match whose relay lost its recording', async () => {
    await server.eu.start('m', ann, bea);
    await server.eu.result('m', { winner: ann, review: true, recorded: false });
    expect(rerunOf('m')).toMatchObject({ result: 'refused', note: expect.stringMatching(/no whole/) });
    expect(server.service.health()).toMatchObject({ review: 1, forOperator: 1 });
  });

  it('leaves a match to the operator only once its recording is an hour late, and runs it even then', async () => {
    await server.eu.start('m', ann, bea);
    await server.eu.result('m', { winner: ann, review: true });
    server.pass(HOUR_MS - 1);
    expect(server.service.health()).toMatchObject({ review: 1, forOperator: 0 });
    server.pass(1);
    expect(server.service.health()).toMatchObject({ review: 1, forOperator: 1 });
    await upload('m');
    await sweep();
    expect(runner.ran).toEqual(['m']);
    expect(server.service.health()).toMatchObject({ review: 1, forOperator: 0 });
    await end(wonBy(0));
    expect(matchOf('m')?.state).toBe('settled');
  });

  it('leaves a settled match alone whose recording the relay had to cut', async () => {
    await play('m', { winner: ann, reason: 'resigned', recorded: false });
    server.pass(HOUR_MS);
    await sweep();
    expect(runner.ran).toEqual([]);
    expect(matchOf('m')?.state).toBe('settled');
    expect(rerunOf('m')).toMatchObject({ result: 'refused', note: expect.stringMatching(/no whole/) });
  });

  it('keeps an operator request until the content came, for a match nobody else waits for', async () => {
    await play('m', { winner: ann, review: true });
    server.ranked.matches.void('m');
    await end({ kind: 'later', note: 'the host is down' });
    server.ranked.reruns.ask('m');
    await sweep();
    await end({ kind: 'later', note: 'the host is down' });
    expect(rerunOf('m')).toMatchObject({ result: 'later', askedAt: expect.any(Number) });
    await sweep();
    expect(runner.ran).toEqual(['m', 'm']);
    server.pass(15 * MINUTE_MS);
    await sweep();
    expect(runner.ran).toEqual(['m', 'm', 'm']);
    await end(wonBy(0));
    expect(rerunOf('m')).toMatchObject({ result: 'noted', askedAt: null });
  });
});
