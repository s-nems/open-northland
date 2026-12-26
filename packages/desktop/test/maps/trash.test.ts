import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShellMapStores } from '../../src/maps/combined.js';
import { type MapDisk, nodeMapDisk } from '../../src/maps/disk.js';
import {
  cleanOwnTrash,
  createRemovalTrash,
  moveToOwnTrash,
  OWN_TRASH_KEEPS_DAYS,
} from '../../src/maps/trash.js';
import { mapFiles, SUFFIXES } from './support.js';

const LAKE = '0b5f3c1e-2d4a-4c6b-8e9f-1a2b3c4d5e6f';
const LAKE_FILES = [...mapFiles(LAKE, 'Jezioro')];
const LAKE_RECORD = {
  mapId: LAKE,
  entryId: LAKE,
  source: 'editor',
  revision: randomUUID(),
  suffixes: [...SUFFIXES],
};
const DAY_MS = 24 * 60 * 60 * 1000;
const refuse = () => Promise.reject(new Error('no trash here'));

describe("the shell's trash", () => {
  let profile: string;
  let work: string;
  let own: string;
  beforeEach(async () => {
    profile = await mkdtemp(join(tmpdir(), 'on-map-trash-'));
    work = join(profile, 'Maps');
    own = join(profile, 'trash');
    await mkdir(work);
  });
  afterEach(() => rm(profile, { recursive: true, force: true }));

  it('uses the system trash where it takes a path, and creates no own trash', async () => {
    const removed: string[] = [];
    const trash = createRemovalTrash(own, async (path) => {
      removed.push(path);
      await rm(path, { recursive: true });
    });
    const folder = join(work, 'Jezioro');
    await mkdir(folder);
    await writeFile(join(folder, 'notes.txt'), 'mine');
    await trash.systemOrOwn(folder);
    expect(removed).toEqual([folder]);
    await expect(readdir(own)).rejects.toThrow();
  });

  it('moves a path the system refuses into the own trash under a free name', async () => {
    const trash = createRemovalTrash(own, refuse);
    const map = join(work, 'Jezioro');
    await mkdir(map);
    await writeFile(join(map, 'notes.txt'), 'mine');
    await trash.systemOrOwn(map);
    expect(await readdir(own)).toEqual(['Jezioro']);
    expect(await readdir(join(own, 'Jezioro'))).toEqual(['notes.txt']);
    await expect(readdir(map)).rejects.toThrow();

    await writeFile(map, 'again');
    await trash.systemOrOwn(map);
    await writeFile(map, 'third');
    await trash.systemOrOwn(map);
    expect((await readdir(own)).sort()).toEqual(['Jezioro', 'Jezioro (2)', 'Jezioro (3)']);
  });

  it('keeps a file ending when a version of the same name is in the own trash', async () => {
    const trash = createRemovalTrash(own, refuse);
    for (const text of ['one', 'two']) {
      await writeFile(join(work, '1.0.zip'), text);
      await trash.systemOrOwn(join(work, '1.0.zip'));
    }
    expect((await readdir(own)).sort()).toEqual(['1.0 (2).zip', '1.0.zip']);
  });

  it('leaves a map removed from the list to the page when the system refuses it, and keeps versions in the own trash', async () => {
    const trash = createRemovalTrash(own, refuse);
    const map = join(work, 'Jezioro');
    await mkdir(map);
    await expect(trash.fromList(map)).rejects.toThrow('no trash here');
    expect(await readdir(work)).toEqual(['Jezioro']);
    expect(await readdir(profile)).toEqual(['Maps']);

    await writeFile(join(work, 'version.zip'), 'zip');
    await trash.systemOrOwn(join(work, 'version.zip'));
    expect(await readdir(own)).toEqual(['version.zip']);
  });

  it('rejects when neither the system nor the own trash takes the path', async () => {
    const disk: MapDisk = {
      ...nodeMapDisk,
      rename: refuse,
    };
    const trash = createRemovalTrash(own, refuse, disk);
    const file = join(work, 'map.zip');
    await writeFile(file, 'zip');
    await expect(trash.systemOrOwn(file)).rejects.toThrow('no trash here');
    expect(await readdir(work)).toEqual(['map.zip']);
  });

  it('keeps a map the system refuses in the list for the page bin, and moves it out of the bin to the own trash', async () => {
    const userData = join(profile, 'profile');
    await mkdir(userData);
    const stores = createShellMapStores(userData, refuse, nodeMapDisk);
    expect(await stores.maps.commit([], [{ record: LAKE_RECORD, files: LAKE_FILES }])).toBe('committed');
    expect(await stores.maps.commit([LAKE], [])).toBe('notTrashed');
    expect(await readdir(join(userData, 'Maps'))).toEqual(['Jezioro']);
    expect((await stores.maps.list()).map((record) => record.mapId)).toEqual([LAKE]);

    const binned = {
      ...LAKE_RECORD,
      revision: randomUUID(),
      editor: { width: 12, height: 12, copyOf: null, binnedAt: 1_700_000_000_000, check: {} },
    };
    expect(
      await stores.maps.commit(
        [],
        [
          {
            record: binned,
            files: [],
            keep: { revision: LAKE_RECORD.revision, suffixes: [...SUFFIXES] },
          },
        ],
      ),
    ).toBe('committed');
    const reopened = createShellMapStores(userData, refuse, nodeMapDisk);
    expect((await reopened.maps.list())[0]?.editor).toMatchObject({
      binnedAt: 1_700_000_000_000,
    });

    expect(await reopened.maps.commit([LAKE], [])).toBe('committed');
    expect(await reopened.maps.list()).toEqual([]);
    expect(await readdir(join(userData, 'trash'))).toEqual(['Jezioro']);
    expect(await readdir(join(userData, 'Maps'))).toEqual([]);
  });

  it('marks a moved entry with the time it enters the own trash', async () => {
    const old = new Date(Date.now() - (OWN_TRASH_KEEPS_DAYS + 10) * DAY_MS);
    const map = join(work, 'Jezioro');
    await mkdir(map);
    await utimes(map, old, old);
    const before = Date.now();
    const target = await moveToOwnTrash(own, map, nodeMapDisk);
    const entry = await stat(target);
    expect(entry.mtimeMs).toBeGreaterThanOrEqual(before - 1000);
    expect(entry.mtimeMs).toBeLessThanOrEqual(Date.now() + 1000);

    await cleanOwnTrash(own);
    expect(await readdir(own)).toEqual(['Jezioro']);
  });

  it('deletes entries older than 30 days from the own trash and keeps newer ones', async () => {
    await mkdir(own);
    const now = 1_800_000_000_000;
    const old = new Date(now - (OWN_TRASH_KEEPS_DAYS + 1) * DAY_MS);
    const recent = new Date(now - (OWN_TRASH_KEEPS_DAYS - 1) * DAY_MS);
    await mkdir(join(own, 'OldMap'));
    await writeFile(join(own, 'OldMap', 'notes.txt'), 'old');
    await utimes(join(own, 'OldMap'), old, old);
    await writeFile(join(own, 'old.zip'), 'old');
    await utimes(join(own, 'old.zip'), old, old);
    await mkdir(join(own, 'NewMap'));
    await utimes(join(own, 'NewMap'), recent, recent);
    await writeFile(join(own, 'new.zip'), 'new');
    await utimes(join(own, 'new.zip'), recent, recent);

    await cleanOwnTrash(own, now);
    expect((await readdir(own)).sort()).toEqual(['NewMap', 'new.zip']);
  });

  it('cleans the own trash when the shell stores start', async () => {
    const userData = join(profile, 'startup-profile');
    const old = join(userData, 'trash', 'OldMap');
    await mkdir(old, { recursive: true });
    const past = new Date(Date.now() - (OWN_TRASH_KEEPS_DAYS + 1) * DAY_MS);
    await utimes(old, past, past);

    createShellMapStores(userData, refuse, nodeMapDisk);
    await vi.waitFor(async () => expect(await readdir(join(userData, 'trash'))).toEqual([]));
  });
});
