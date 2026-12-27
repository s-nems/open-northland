import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RerunProcess } from '../../../src/ranked/rerun/runner.js';

const STAND_IN = fileURLToPath(new URL('../../support/rerun-child.mjs', import.meta.url));
const JOB = {
  map: 'island',
  speed: 3,
  players: [],
  recording: fileURLToPath(import.meta.url),
  contentUrl: '',
  cacheDir: join(tmpdir(), 'on-api-no-such-cache'),
};
const SMALL_MB = 48;
const AMPLE_MB = 2048;
/** Long against the start of a process on a loaded machine. */
const AMPLE_MS = 60_000;
/** Windows ends an aborted process with an exit code. */
const ABORTS_BY_SIGNAL = process.platform !== 'win32';

describe('RerunProcess', () => {
  const runnerOf = (limits: Partial<{ memoryMb: number; timeoutMs: number }> = {}) =>
    new RerunProcess(STAND_IN, { memoryMb: AMPLE_MB, timeoutMs: AMPLE_MS, ...limits });

  it('passes the report on and keeps the server environment to itself', async () => {
    process.env.API_MAIL_KEY = 'secret';
    try {
      const report = await runnerOf().run({ ...JOB, match: 'answers' });
      expect(report).toMatchObject({ kind: 'refused', note: expect.not.stringContaining('secret') });
    } finally {
      delete process.env.API_MAIL_KEY;
    }
  });

  it('lets a run read its recording, and nothing else of the server', async () => {
    const report = await runnerOf().run({ ...JOB, match: 'looksAround' });
    expect(report).toEqual({ kind: 'refused', note: 'recording, ERR_ACCESS_DENIED, ERR_ACCESS_DENIED' });
  });

  it('says how a run broke off, whose process died or never came to an end', async () => {
    const note = async (match: string, limits?: { timeoutMs: number }) => {
      const report = await runnerOf(limits).run({ ...JOB, match });
      expect(report.kind).toBe('unfinished');
      return 'note' in report ? report.note : '';
    };
    expect(await note('crashes')).toMatch(/code 3/);
    expect(await note('neverEnds', { timeoutMs: 1000 })).toMatch(/after 1 seconds/);
    if (ABORTS_BY_SIGNAL) expect(await note('isKilled')).toMatch(/SIGKILL/);
    const nowhere = new RerunProcess('/no/such/program.js', { memoryMb: AMPLE_MB, timeoutMs: AMPLE_MS });
    expect(await nowhere.run({ ...JOB, match: 'answers' })).toMatchObject({ kind: 'unfinished' });
  });

  it.skipIf(!ABORTS_BY_SIGNAL)('loses only the process of a run that fills its memory', async () => {
    const report = await runnerOf({ memoryMb: SMALL_MB }).run({ ...JOB, match: 'fillsItsHeap' });
    expect(report).toEqual({ kind: 'unfinished', note: 'it ran out of memory' });
  });

  it('ends the run going on when the server closes and starts no other', async () => {
    const runner = runnerOf();
    const run = runner.run({ ...JOB, match: 'neverEnds' });
    runner.stop();
    expect(await run).toEqual({ kind: 'stopped' });
    expect(await runner.run({ ...JOB, match: 'answers' })).toEqual({ kind: 'stopped' });
  });
});
