import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nodeMapDisk } from '../../../src/maps/disk.js';
import { rollForward, writeLooseFiles } from '../../../src/maps/folders/journal.js';
import { encode, failingDisk } from '../support.js';

const OLD = { 'm.meta.json': 'old meta', 'm.terrain.json': 'old terrain', 'm.texts.json': 'old texts' };
const NEW = { 'm.meta.json': 'new meta', 'm.terrain.json': 'new terrain', 'Notes.txt': 'kept' };
const WRITES = new Map([
  ['m.meta.json', encode('new meta')],
  ['m.terrain.json', encode('new terrain')],
]);
const REMOVES = ['m.texts.json'];

async function contents(folder: string): Promise<Record<string, string>> {
  const names = (await readdir(folder)).sort();
  return Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await readFile(join(folder, name), 'utf8')] as const)),
  );
}

describe("a save of an author's map into its folder", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'on-map-folder-'));
    for (const [name, text] of Object.entries(OLD)) await writeFile(join(folder, name), text);
    await writeFile(join(folder, 'Notes.txt'), 'kept');
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('replaces the changed files, deletes those the map no longer has and leaves the rest', async () => {
    await writeLooseFiles(nodeMapDisk, folder, WRITES, REMOVES);
    expect(await contents(folder)).toEqual(NEW);
  });

  it('leaves the old files or, rolled forward at the next start, the new ones whatever step a crash cut', async () => {
    const counted = failingDisk(0, false);
    await writeLooseFiles(counted.disk, folder, WRITES, REMOVES);
    const steps = counted.calls();
    const old = { ...OLD, 'Notes.txt': 'kept' };
    for (let step = 1; step <= steps; step++) {
      await rm(folder, { recursive: true });
      await mkdir(folder);
      for (const [name, text] of Object.entries(old)) await writeFile(join(folder, name), text);
      await writeLooseFiles(failingDisk(step, true).disk, folder, WRITES, REMOVES).catch(() => undefined);
      await rollForward(nodeMapDisk, folder);
      const after = await contents(folder);
      expect([old, NEW], `crash at step ${step} of ${steps}`).toContainEqual(after);
    }
  });

  it('goes through at once when a step past the journal fails without a crash', async () => {
    const renameStep = 6;
    await writeLooseFiles(failingDisk(renameStep, false).disk, folder, WRITES, REMOVES);
    expect(await contents(folder)).toEqual(NEW);
  });

  it('takes away staged files a save left without a whole journal, and a journal cut short', async () => {
    await writeFile(join(folder, '.saving-0123456789ab'), 'half');
    await writeFile(join(folder, '.saving.json'), '{"renames":[[".saving-0123456789ab","m.meta.js');
    await rollForward(nodeMapDisk, folder);
    expect(await contents(folder)).toEqual({ ...OLD, 'Notes.txt': 'kept' });
  });
});
