import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MapFileSuffix } from '@open-northland/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDesktopMapStore } from '../../src/maps/store.js';
import { createDesktopVersionStore } from '../../src/maps/versions.js';
import { encode, failingDisk, pack } from './support.js';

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

describe("the shell's versions of a map", () => {
  let root: string;
  let trashed: string[];
  const trash = async (path: string) => {
    trashed.push(path);
    await rm(path, { recursive: true });
  };
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'on-map-versions-'));
    trashed = [];
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('writes named versions by label and automatic ones by local time and reason, never over another', async () => {
    const versions = createDesktopVersionStore(root, trash);
    await versions.putVersion(LAKE, { kind: 'manual' }, zipOf(LAKE, 3, '4.0: final'), MADE_AT);
    await versions.putVersion(LAKE, { kind: 'manual' }, zipOf(LAKE, 4, '4.0: final'), MADE_AT);
    await versions.putVersion(LAKE, SESSION, zipOf(LAKE, 5), MADE_AT);
    await versions.putVersion('con', { kind: 'manual' }, zipOf('con', 1, '1.0'), MADE_AT);

    expect((await readdir(join(root, LAKE))).sort()).toEqual(['4.0 final (2).zip', '4.0 final.zip', 'Auto']);
    expect(await readdir(join(root, LAKE, 'Auto'))).toEqual(['2026-12-03 14-05 session.zip']);
    expect(await readdir(join(root, 'con~'))).toEqual(['1.0.zip']);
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
    const versions = createDesktopVersionStore(root, trash);
    await mkdir(join(root, LAKE, 'Auto'), { recursive: true });
    await writeFile(join(root, LAKE, 'Auto', 'kept by hand.zip'), zipOf(LAKE, 2));
    await writeFile(join(root, LAKE, 'Auto', 'my session.zip'), zipOf(LAKE, 2));
    await writeFile(join(root, LAKE, 'other map.zip'), zipOf('hill', 2));
    await writeFile(join(root, LAKE, 'notes.txt'), 'x');
    const listed = await versions.listVersions(LAKE);
    // A file in Auto/ the editor did not name lists as a named version, which no prune removes, even
    // one whose name ends in a reason's words.
    expect(listed.map((each) => [each.name, each.kind]).sort()).toEqual([
      ['Auto/kept by hand.zip', 'manual'],
      ['Auto/my session.zip', 'manual'],
    ]);
  });

  it('refuses a name it never made, a zip of another map and a symbolic folder', async () => {
    const versions = createDesktopVersionStore(root, trash);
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
      await symlink(outside, join(root, LAKE));
      await expect(versions.listVersions(LAKE)).rejects.toThrow('Symbolic storage directory');
      await expect(versions.putVersion(LAKE, SESSION, zipOf(LAKE, 1), MADE_AT)).rejects.toThrow(
        'Symbolic storage directory',
      );
      expect(await readdir(outside)).toEqual([]);
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });

  it('answers a full disk without leaving a file, and keeps a version the trash refuses', async () => {
    // The folder is made, then the staged file is cut short by a full disk.
    const full = createDesktopVersionStore(root, trash, failingDisk(2, false).disk);
    expect(await full.putVersion(LAKE, { kind: 'manual' }, zipOf(LAKE, 1, '1.0'), MADE_AT)).toBe('full');
    expect(await readdir(join(root, LAKE))).toEqual([]);

    const refusing = createDesktopVersionStore(root, () => Promise.reject(new Error('no trash here')));
    await refusing.putVersion(LAKE, { kind: 'manual' }, zipOf(LAKE, 1, '1.0'), MADE_AT);
    expect(await refusing.removeVersion(LAKE, '1.0.zip')).toBe('failed');
    expect(await readdir(join(root, LAKE))).toEqual(['1.0.zip']);
  });

  it('moves the versions of a map the installed store removed into the trash, and keeps those of a map it wrote again', async () => {
    const versions = createDesktopVersionStore(join(root, 'versions'), trash);
    const maps = createDesktopMapStore(join(root, 'maps'), undefined, undefined, versions.removeMapVersions);
    for (const mapId of [LAKE, 'hill']) {
      await maps.commit([], [pack(mapId, mapId)]);
      await versions.putVersion(mapId, { kind: 'manual' }, zipOf(mapId, 1, '1.0'), MADE_AT);
    }
    await maps.commit([LAKE, 'hill'], [pack('hill', 'hill again')]);
    expect(trashed).toEqual([join(root, 'versions', LAKE)]);
    expect(await versions.listVersions(LAKE)).toEqual([]);
    expect((await versions.listVersions('hill')).map((each) => each.name)).toEqual(['1.0.zip']);
  });
});
