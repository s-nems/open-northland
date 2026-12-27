import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Match } from '../../../src/ranked/matches.js';
import {
  DiskFullError,
  RecordingBusyError,
  RecordingStore,
  type RecordingStoreOptions,
} from '../../../src/ranked/recordings/recording-store.js';
import { type RankedWorld, rankedWorld } from '../../support/ranked-fixture.js';

const BYTES = Buffer.from('a recording');
const SHA256 = createHash('sha256').update(BYTES).digest('hex');

describe('the store of recordings', () => {
  let dir: string;
  let world: RankedWorld;
  let match: Match;
  const storeWith = async (options: Partial<RecordingStoreOptions> = {}): Promise<RecordingStore> => {
    const { matches } = world.ranked;
    const store = new RecordingStore({ dir, matches, maxBytes: null, log: () => undefined, ...options });
    await store.open();
    return store;
  };
  const kept = () => world.ranked.matches.byId(match.id)?.recording;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'on-api-recordings-'));
    world = rankedWorld();
    world.ranked.seasons.start('First');
    match = world.start('m', world.join('Ann'), world.join('Bea')) ?? expect.fail('no match');
  });
  afterEach(async () => {
    world.database.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('takes nothing while the disk has less free than the server keeps back', async () => {
    const store = await storeWith({ diskReserveBytes: Number.MAX_VALUE });
    await expect(store.take(match, Readable.from([BYTES]), SHA256)).rejects.toThrow(DiskFullError);
    expect(await store.room()).toBe(0);
    expect(kept()).toBeNull();
  });

  it('gives up on a relay that stopped sending and leaves nothing of it', async () => {
    const store = await storeWith({ silenceMs: 50 });
    const stalled = new Readable({ read: () => undefined });
    stalled.push(BYTES);
    await expect(store.take(match, stalled, SHA256)).rejects.toThrow(/abort/);
    expect(await readdir(join(dir, '.tmp'))).toEqual([]);
    await store.take(match, Readable.from([BYTES]), SHA256);
    expect(await readFile(join(dir, 'm.jsonl.gz'))).toEqual(BYTES);
  });

  it('writes one upload of a match at a time', async () => {
    const store = await storeWith();
    const slow = new Readable({ read: () => undefined });
    slow.push(BYTES);
    const first = store.take(match, slow, SHA256);
    await expect(store.take(match, Readable.from([BYTES]), SHA256)).rejects.toThrow(RecordingBusyError);
    slow.push(null);
    await first;
    expect(kept()).toEqual({ sha256: SHA256, bytes: BYTES.length });
  });

  it('leaves an old file whose match gets its recording now', async () => {
    const store = await storeWith();
    const other = world.start('other', world.join('Cid'), world.join('Dora')) ?? expect.fail('no match');
    await store.take(other, Readable.from([BYTES]), SHA256);
    await writeFile(join(dir, 'm.jsonl.gz'), 'of a lost database');
    const slow = new Readable({ read: () => undefined });
    const upload = store.take(match, slow, SHA256);
    await store.dropStrays(Number.POSITIVE_INFINITY);
    expect(await readdir(dir)).toEqual(['.tmp', 'm.jsonl.gz', 'other.jsonl.gz']);
    slow.push(BYTES);
    slow.push(null);
    await upload;
    await store.dropStrays(Number.POSITIVE_INFINITY);
    expect(await readFile(join(dir, 'm.jsonl.gz'))).toEqual(BYTES);
  });
});
