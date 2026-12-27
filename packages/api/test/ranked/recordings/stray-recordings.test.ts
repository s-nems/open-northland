import { readdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { DAY_MS, HOUR_MS } from '../../support/ranked-fixture.js';
import { gzipped, type RankedServer, startRankedServer } from '../../support/ranked-server.js';

let server: RankedServer;
const stored = () => readdir(join(server.dir, 'recordings'));
/** Leaves a file in the directory of the recordings, written `days` ago. */
const leave = async (name: string, days: number) => {
  const path = join(server.dir, 'recordings', name);
  await writeFile(path, 'a recording');
  await age(path, days);
};
const age = (path: string, days: number) => {
  const written = new Date(server.now - days * DAY_MS);
  return utimes(path, written, written);
};
const look = async () => {
  await server.service.sweep();
  await server.service.quiet.idle();
};
const record = async (id: string) => {
  await server.eu.start(id, server.join('Ann'), server.join('Bea'));
  await server.eu.recording(id, gzipped('whole'));
};

beforeEach(async () => {
  server = await startRankedServer();
  server.ranked.seasons.start('First');
});
afterEach(() => server.close());

it('goes at night once it is 30 days old and no match names it', async () => {
  await record('named');
  await age(join(server.dir, 'recordings', 'named.jsonl.gz'), 90);
  await leave('old.jsonl.gz', 31);
  await leave('young.jsonl.gz', 28);
  await leave('note.txt', 31);
  await look();
  expect(await stored()).toContain('old.jsonl.gz');
  server.pass(HOUR_MS);
  await look();
  const left = ['.tmp', 'named.jsonl.gz', 'note.txt', 'young.jsonl.gz'];
  expect(await stored()).toEqual(left);
  await leave('later.jsonl.gz', 31);
  await look();
  expect(await stored()).toContain('later.jsonl.gz');
  // The day in between makes the next night look again.
  server.pass(12 * HOUR_MS);
  await look();
  server.pass(12 * HOUR_MS);
  await look();
  expect(await stored()).toEqual(left);
});

it('stays while the database knows no recording at all, as it may be the wrong one', async () => {
  await leave('old.jsonl.gz', 31);
  server.pass(HOUR_MS);
  await look();
  expect(await stored()).toEqual(['.tmp', 'old.jsonl.gz']);
});
