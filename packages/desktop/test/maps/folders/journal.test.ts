import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nodeMapDisk } from '../../../src/maps/disk.js';
import { ForeignFolder } from '../../../src/maps/folders/folder.js';
import { rollForward, writeLooseFiles } from '../../../src/maps/folders/journal.js';
import { encode, failingDisk } from '../support.js';

const M = '0b5f3c1e-2d4a-4c6b-8e9f-1a2b3c4d5e6f';
const OLD = {
  [`${M}.meta.json`]: 'old meta',
  [`${M}.terrain.json`]: 'old terrain',
  [`${M}.texts.json`]: 'old texts',
};
const NEW = { [`${M}.meta.json`]: 'new meta', [`${M}.terrain.json`]: 'new terrain', 'Notes.txt': 'kept' };
const WRITES = new Map([
  [`${M}.meta.json`, encode('new meta')],
  [`${M}.terrain.json`, encode('new terrain')],
]);
const REMOVES = [`${M}.texts.json`];
const STAGED = '.saving-0123456789ab';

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
    await writeLooseFiles(nodeMapDisk, folder, M, WRITES, REMOVES);
    expect(await contents(folder)).toEqual(NEW);
  });

  it('leaves the old files or, rolled forward at the next start, the new ones whatever step a crash cut', async () => {
    const counted = failingDisk(0, false);
    await writeLooseFiles(counted.disk, folder, M, WRITES, REMOVES);
    const steps = counted.calls();
    const old = { ...OLD, 'Notes.txt': 'kept' };
    for (let step = 1; step <= steps; step++) {
      await rm(folder, { recursive: true });
      await mkdir(folder);
      for (const [name, text] of Object.entries(old)) await writeFile(join(folder, name), text);
      await writeLooseFiles(failingDisk(step, true).disk, folder, M, WRITES, REMOVES).catch(() => undefined);
      await rollForward(nodeMapDisk, folder, M);
      const after = await contents(folder);
      expect([old, NEW], `crash at step ${step} of ${steps}`).toContainEqual(after);
    }
  });

  it('goes through at once when a step past the journal fails without a crash', async () => {
    // Two staged files, the journal staged, a flush, its rename, a flush: the first file's rename.
    const renameStep = 7;
    await writeLooseFiles(failingDisk(renameStep, false).disk, folder, M, WRITES, REMOVES);
    expect(await contents(folder)).toEqual(NEW);
  });

  it('takes away staged files a save left without a journal', async () => {
    await writeFile(join(folder, STAGED), 'half');
    await rollForward(nodeMapDisk, folder, M);
    expect(await contents(folder)).toEqual({ ...OLD, 'Notes.txt': 'kept' });
  });

  it('leaves a folder whose journal names anything but the map files and its own staged ones', async () => {
    await mkdir(join(folder, 'Versions'));
    await writeFile(join(folder, 'Versions', 'v.zip'), 'version');
    await writeFile(join(folder, STAGED), 'staged');
    const hostile = [
      '{"renames":[[".saving-0123456789ab","m.meta.js',
      JSON.stringify({ renames: [], removes: ['Versions'] }),
      JSON.stringify({ renames: [], removes: ['../x'] }),
      JSON.stringify({ renames: [], removes: ['Notes.txt'] }),
      JSON.stringify({ renames: [[STAGED, 'Notes.txt']], removes: [] }),
      JSON.stringify({ renames: [['Notes.txt', `${M}.meta.json`]], removes: [] }),
    ];
    for (const journal of hostile) {
      await writeFile(join(folder, '.saving.json'), journal);
      await expect(rollForward(nodeMapDisk, folder, M), journal).rejects.toThrow(ForeignFolder);
      await expect(writeLooseFiles(nodeMapDisk, folder, M, WRITES, REMOVES), journal).rejects.toThrow(
        ForeignFolder,
      );
      expect((await readdir(folder)).sort()).toEqual(
        ['.saving.json', STAGED, 'Notes.txt', 'Versions', ...Object.keys(OLD)].sort(),
      );
      expect(await readFile(join(folder, '.saving.json'), 'utf8')).toBe(journal);
    }
    expect(await readdir(join(folder, 'Versions'))).toEqual(['v.zip']);
  });

  it('refuses a save that names a file of anybody but the map, and writes nothing', async () => {
    await expect(writeLooseFiles(nodeMapDisk, folder, M, WRITES, ['Notes.txt'])).rejects.toThrow();
    await expect(
      writeLooseFiles(nodeMapDisk, folder, M, new Map([['notes.txt', encode('x')]]), []),
    ).rejects.toThrow();
    expect(await contents(folder)).toEqual({ ...OLD, 'Notes.txt': 'kept' });
  });
});
