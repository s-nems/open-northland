import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { MAX_RECORDING_BYTES } from '@open-northland/net-protocol';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { rerun } from '../../../../src/ranked/rerun/child/rerun.js';
import type { RerunJob } from '../../../../src/ranked/rerun/report.js';
import { gzipped } from '../../../support/ranked-server.js';
import {
  type ContentHost,
  ISLAND,
  type IslandRecording,
  islandFiles,
  NEXT_TREE,
  recordIsland,
  startContentHost,
  TREE,
} from '../../../support/rerun-world.js';

const BUILD = 'the-build';
const ANN = 'account-ann';
const BEA = 'account-bea';
const AMPLE_MB = 64 * 1024;

describe('running a match again', () => {
  let dir: string;
  let host: ContentHost;
  let played: IslandRecording;
  let job: RerunJob;
  const kept = () => readdir(job.cacheDir);
  const runOf = async (bytes: Uint8Array, change: Partial<RerunJob> = {}) => {
    await writeFile(job.recording, bytes);
    return rerun({ ...job, ...change }, BUILD);
  };
  beforeAll(async () => {
    played = await recordIsland({ match: 'm', accounts: [ANN, BEA], build: BUILD });
  });
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'on-api-rerun-'));
    host = await startContentHost();
    job = {
      match: 'm',
      map: ISLAND,
      speed: 3,
      players: [
        { account: ANN, seat: 0 },
        { account: BEA, seat: 1 },
      ],
      recording: join(dir, 'm.jsonl.gz'),
      contentUrl: host.url,
      cacheDir: join(dir, 'content'),
      memoryMb: AMPLE_MB,
    };
  });
  afterEach(async () => {
    await host.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('comes to the end the players saw, on the content the web host serves', async () => {
    const report = await runOf(gzipped(played.text));
    expect(report).toMatchObject({
      kind: 'played',
      tick: played.tick,
      hash: played.hash,
      ending: { tick: played.tick, winner: 0, cause: 'defeat' },
      failure: null,
      footer: { tick: played.tick, hash: played.hash },
      strange: null,
    });
  });

  it('names an order the game never sends, and runs on as the players did', async () => {
    const order = { v: 2, origin: 'player', player: 1, command: { kind: 'noSuchCommand' } };
    const frame = JSON.stringify({ kind: 'frame', tick: 5, commands: [{ envelope: order, sequence: 0 }] });
    const report = await runOf(gzipped(played.text.replace('{"kind":"frame"', `${frame}\n{"kind":"frame"`)));
    expect(report).toMatchObject({ hash: played.hash, strange: { count: 1, seat: 1, tick: 5 } });
  });

  it('refuses what is no recording of the match, without repeating what is in it', async () => {
    const says = async (bytes: Uint8Array, change: Partial<RerunJob> = {}) => {
      const report = await runOf(bytes, change);
      expect(report.kind).toBe('refused');
      return 'note' in report ? report.note : '';
    };
    const text = gzipped(played.text);
    expect(await says(Buffer.from('no gzip'))).toMatch(/does not read/);
    expect(await says(gzipSync(Buffer.alloc(MAX_RECORDING_BYTES + 1, ' ')))).toMatch(/does not read/);
    const damaged = await says(gzipped(played.text.replace('"good luck"', '"good luck" Ann said')));
    expect(damaged).toMatch(/recording line 2/);
    expect(damaged).not.toMatch(/Ann|good luck/);
    expect(await says(text, { match: 'another' })).toMatch(/another match/);
    expect(await says(text, { map: 'mainland' })).toMatch(/another match/);
    expect(await says(text, { speed: 2 })).toMatch(/another match/);
    const swapped = [
      { account: BEA, seat: 0 },
      { account: ANN, seat: 1 },
    ];
    expect(await says(text, { players: swapped })).toMatch(/another match/);
    expect(host.asked).toEqual([]);
  });

  it('refuses a match of another build of the game, naming its version', async () => {
    await writeFile(job.recording, gzipped(played.text));
    const report = await rerun(job, 'a-later-build');
    expect(report).toMatchObject({ kind: 'refused', note: expect.stringMatching(/version dev/) });
  });

  it('refuses a match whose content or map the web host does not serve', async () => {
    const files = islandFiles();
    const { goods, ...rules } = files['/ir.json'] as { goods: { weight: number }[] };
    const heavier = { ...rules, goods: goods.map((good) => ({ ...good, weight: 2 })) };
    const { [`/maps/${ISLAND}.script.json`]: _script, ...unscripted } = files;
    for (const [tree, changed] of [
      [TREE, { ...files, '/ir.json': heavier }],
      [NEXT_TREE, unscripted],
    ] as const) {
      host.tree = tree;
      host.files = changed;
      const report = await runOf(gzipped(played.text));
      expect(report).toMatchObject({ kind: 'refused', note: expect.stringMatching(/no longer serves/) });
    }
  });

  it('reads a file once and keeps it for the matches left when the host moves on', async () => {
    await runOf(gzipped(played.text));
    await runOf(gzipped(played.text));
    expect(host.asked.filter((path) => path.endsWith('/ir.json'))).toEqual([`/c/${TREE}/ir.json`]);
    host.tree = NEXT_TREE;
    host.files = {};
    expect(await runOf(gzipped(played.text))).toMatchObject({ kind: 'played', hash: played.hash });
    host.broken = true;
    expect(await runOf(gzipped(played.text))).toMatchObject({ kind: 'played', hash: played.hash });
    expect(await kept()).toEqual([TREE]);
  });

  it('keeps nothing of a development server, which names no tree', async () => {
    host.tree = null;
    expect(await runOf(gzipped(played.text))).toMatchObject({ kind: 'played', hash: played.hash });
    await expect(kept()).rejects.toThrow(/ENOENT/);
  });

  it('puts the match off while the host is down, and reads a spoiled file anew', async () => {
    host.broken = true;
    expect(await runOf(gzipped(played.text))).toMatchObject({ kind: 'later' });
    host.broken = false;
    await runOf(gzipped(played.text));
    await writeFile(join(job.cacheDir, TREE, 'ir.json'), '{"half":');
    expect(await runOf(gzipped(played.text))).toMatchObject({ kind: 'later' });
    expect(await runOf(gzipped(played.text))).toMatchObject({ kind: 'played', hash: played.hash });
  });
});
