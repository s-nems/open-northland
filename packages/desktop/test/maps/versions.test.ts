import { mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MapFileSuffix } from '@open-northland/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type MapDisk, nodeMapDisk } from '../../src/maps/disk.js';
import { storageFolder } from '../../src/maps/manifest.js';
import { createDesktopVersionStore, type VersionPlaces } from '../../src/maps/versions.js';
import { encode, failingDisk } from './support.js';

const LAKE = 'lake';
/** 2026-12-03 14:05 in the local time of the machine running the test, which names the file. */
const MADE_AT = new Date(2026, 11, 3, 14, 5).getTime();
const SESSION = { kind: 'auto', reason: 'session' } as const;

/** A zip of map `mapId` at `revision`, labelled `label`. */
function zipOf(mapId: string, revision: number, label?: string): Uint8Array {
  const meta = {
    header: { document: 'meta', format: 1, map: mapId },
    identity: { revision, ...(label === undefined ? {} : { version: { label, revision } }) },
  };
  return mapZip(mapId, new Map<MapFileSuffix, Uint8Array>([['.meta.json', encode(JSON.stringify(meta))]]));
}

/** Map folders under `root` named by map id, as the author maps' store places them. */
const placesIn = (root: string): VersionPlaces => ({
  serial: (run) => run(),
  folderOf: async (mapId) => ((await storageFolder(join(root, mapId))) ? join(root, mapId) : null),
});

describe("the shell's versions of a map", () => {
  let root: string;
  let lake: string;
  const trash = (path: string) => rm(path, { recursive: true });
  const versionsOf = (disk?: MapDisk) => createDesktopVersionStore(placesIn(root), trash, disk);
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'on-map-versions-'));
    lake = join(root, LAKE, 'Versions');
    await mkdir(join(root, LAKE));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('writes named versions by label and automatic ones by local time and reason, never over another', async () => {
    const versions = versionsOf();
    await versions.putVersion(LAKE, { kind: 'manual' }, zipOf(LAKE, 3, '4.0: final'), MADE_AT);
    await versions.putVersion(LAKE, { kind: 'manual' }, zipOf(LAKE, 4, '4.0: final'), MADE_AT);
    await versions.putVersion(LAKE, SESSION, zipOf(LAKE, 5), MADE_AT);

    expect((await readdir(lake)).sort()).toEqual(['4.0 final (2).zip', '4.0 final.zip', 'Auto']);
    expect(await readdir(join(lake, 'Auto'))).toEqual(['2026-12-03 14-05 session.zip']);
    const listed = await versions.listVersions(LAKE);
    expect(listed.map((each) => [each.name, each.kind, each.revision, each.madeAt]).sort()).toEqual([
      ['4.0 final (2).zip', 'manual', 4, MADE_AT],
      ['4.0 final.zip', 'manual', 3, MADE_AT],
      ['Auto/2026-12-03 14-05 session.zip', 'auto', 5, MADE_AT],
    ]);
    const read = await versions.readVersion(LAKE, 'Auto/2026-12-03 14-05 session.zip');
    expect(read !== null && Buffer.from(read).equals(Buffer.from(zipOf(LAKE, 5)))).toBe(true);
  });

  it('lists what the disk holds: a file put in by hand, never another map’s zip or a stray file', async () => {
    const versions = versionsOf();
    await mkdir(join(lake, 'Auto'), { recursive: true });
    await writeFile(join(lake, 'Auto', 'kept by hand.zip'), zipOf(LAKE, 2));
    await writeFile(join(lake, 'Auto', 'my session.zip'), zipOf(LAKE, 2));
    await writeFile(join(lake, 'other map.zip'), zipOf('hill', 2));
    await writeFile(join(lake, 'notes.txt'), 'x');
    const listed = await versions.listVersions(LAKE);
    // A file in Auto/ the editor did not name lists as a named version, which no prune removes, even
    // one whose name ends in a reason's words.
    expect(listed.map((each) => [each.name, each.kind]).sort()).toEqual([
      ['Auto/kept by hand.zip', 'manual'],
      ['Auto/my session.zip', 'manual'],
    ]);
  });

  it('refuses a name it never made, a zip of another map and a symbolic folder', async () => {
    const versions = versionsOf();
    for (const name of [
      '../escape.zip',
      'Auto/../x.zip',
      'a\\b.zip',
      '.hidden.zip',
      'Auto/Auto/x.zip',
      'x.txt',
    ])
      expect(() => versions.readVersion(LAKE, name)).toThrow('Invalid version name');
    await expect(versions.putVersion(LAKE, { kind: 'manual' }, zipOf('hill', 1), MADE_AT)).rejects.toThrow(
      'Invalid version zip',
    );
    const outside = await mkdtemp(join(tmpdir(), 'on-map-versions-outside-'));
    try {
      await symlink(outside, lake);
      await expect(versions.listVersions(LAKE)).rejects.toThrow('Symbolic storage directory');
      await expect(versions.putVersion(LAKE, SESSION, zipOf(LAKE, 1), MADE_AT)).rejects.toThrow(
        'Symbolic storage directory',
      );
      expect(await readdir(outside)).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('dates a version before it gets its name, so none is ever listed with another time', async () => {
    const named: number[] = [];
    const versions = versionsOf({
      ...nodeMapDisk,
      rename: async (from, to) => {
        named.push((await stat(from)).mtimeMs);
        await nodeMapDisk.rename(from, to);
      },
    });
    await versions.putVersion(LAKE, SESSION, zipOf(LAKE, 1), MADE_AT);
    expect(named).toEqual([MADE_AT]);
  });

  it('answers a full disk without leaving a file, and keeps a version the trash refuses', async () => {
    // `Versions/` is made, then the staged file is cut short by a full disk.
    const full = versionsOf(failingDisk(2, false).disk);
    expect(await full.putVersion(LAKE, { kind: 'manual' }, zipOf(LAKE, 1, '1.0'), MADE_AT)).toBe('full');
    expect(await readdir(lake)).toEqual([]);

    const refusing = createDesktopVersionStore(placesIn(root), () =>
      Promise.reject(new Error('no trash here')),
    );
    await refusing.putVersion(LAKE, { kind: 'manual' }, zipOf(LAKE, 1, '1.0'), MADE_AT);
    expect(await refusing.removeVersion(LAKE, '1.0.zip')).toBe('failed');
    expect(await readdir(lake)).toEqual(['1.0.zip']);
  });

  it('keeps no version of a map without a folder', async () => {
    const versions = versionsOf();
    await expect(versions.putVersion('hill', SESSION, zipOf('hill', 1), MADE_AT)).rejects.toThrow(
      'No folder holds the map',
    );
    expect(await versions.listVersions('hill')).toEqual([]);
    expect(await versions.readVersion('hill', '1.0.zip')).toBeNull();
    expect(await readdir(root)).toEqual([LAKE]);
  });
});
