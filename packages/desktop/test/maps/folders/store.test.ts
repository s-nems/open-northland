import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type MapDisk, nodeMapDisk } from '../../../src/maps/disk.js';
import { createAuthorMapStore, MapsFolderTooDeep } from '../../../src/maps/folders/store.js';
import { createDesktopVersionStore } from '../../../src/maps/versions.js';
import { encode, failingDisk, mapFiles, meta, SUFFIXES, zipOf } from '../support.js';

const LAKE = '0b5f3c1e-2d4a-4c6b-8e9f-1a2b3c4d5e6f';
const HILL = '7c9d2e4f-1a3b-4c5d-9e8f-0a1b2c3d4e5f';
/** A whole author's map as the page writes it: a new record and every file. */
function wholeMap(mapId: string, title: string) {
  const files = [...mapFiles(mapId, title)];
  const record = { mapId, entryId: mapId, source: 'editor', revision: randomUUID(), suffixes: [...SUFFIXES] };
  return { record, files };
}

/** A write over map `mapId` at `base` that changes its meta document alone. */
function metaWrite(mapId: string, title: string, base: string, revision = 2) {
  const record = { mapId, entryId: mapId, source: 'editor', revision: randomUUID(), suffixes: [...SUFFIXES] };
  return {
    record,
    files: [['.meta.json', encode(meta(mapId, title, revision))]] as const,
    keep: { revision: base, suffixes: SUFFIXES.filter((suffix) => suffix !== '.meta.json') },
  };
}

describe("the author's maps as folders", () => {
  let profile: string;
  let root: string;
  let cache: string;
  let trashed: string[];
  let logged: string[];
  const trash = async (path: string) => {
    trashed.push(path);
    await rm(path, { recursive: true });
  };
  const storeOf = (disk: MapDisk = nodeMapDisk, trashWith = trash) =>
    createAuthorMapStore(root, cache, trashWith, disk, (message) => logged.push(message));
  const revisionOf = async (store: ReturnType<typeof storeOf>, mapId: string) =>
    (await store.list()).find((record) => record.mapId === mapId)?.revision;
  beforeEach(async () => {
    profile = await mkdtemp(join(tmpdir(), 'on-author-maps-'));
    root = join(profile, 'Maps');
    cache = join(profile, 'maps-folder.json');
    trashed = [];
    logged = [];
  });
  afterEach(() => rm(profile, { recursive: true, force: true }));

  it('keeps a map as loose files named as in its zip, in a folder named after its title', async () => {
    const store = storeOf();
    const lake = wholeMap(LAKE, 'Wielka Kolonizacja');
    expect(await store.commit([], [lake])).toBe('committed');
    expect(await readdir(root)).toEqual(['Wielka Kolonizacja']);
    expect((await readdir(join(root, 'Wielka Kolonizacja'))).sort()).toEqual(
      SUFFIXES.map((suffix) => `${LAKE}${suffix}`).sort(),
    );
    expect(await readFile(join(root, 'Wielka Kolonizacja', `${LAKE}.meta.json`), 'utf8')).toBe(
      meta(LAKE, 'Wielka Kolonizacja'),
    );
    expect(await store.list()).toEqual([lake.record]);

    expect(await store.commit([], [metaWrite(LAKE, 'Wielka Kolonizacja', lake.record.revision)])).toBe(
      'committed',
    );
    const read = await storeOf().readMap(LAKE);
    expect(read.files.map(([suffix]) => suffix).sort()).toEqual([...SUFFIXES].sort());
    const documents = await storeOf().readMap(LAKE, 'documents');
    expect(documents.files.map(([suffix]) => suffix).sort()).toEqual(
      SUFFIXES.filter((suffix) => !suffix.startsWith('.asset-')).sort(),
    );
  });

  it('numbers a second map of one title', async () => {
    const store = storeOf();
    await store.commit([], [wholeMap(LAKE, 'Wyspa')]);
    await store.commit([], [wholeMap(HILL, 'wyspa')]);
    expect((await readdir(root)).sort()).toEqual(['Wyspa', 'wyspa (2)']);
  });

  it('makes each record again from the disk once the cache is gone, and serves the same files', async () => {
    const lake = wholeMap(LAKE, 'Jezioro');
    await storeOf().commit([], [lake]);
    await rm(cache);
    const rebuilt = storeOf();
    const [record] = await rebuilt.list();
    expect(record).toMatchObject({
      mapId: LAKE,
      entryId: LAKE,
      source: 'editor',
      mapFormat: MAP_FORMAT_VERSION,
      suffixes: [...SUFFIXES].sort(),
      index: { name: { eng: 'Jezioro' } },
      editor: { width: 12, height: 12, copyOf: null, binnedAt: null },
    });
    expect(record?.revision).not.toBe(lake.record.revision);
    const read = await rebuilt.readMap(LAKE);
    expect(read.record).toEqual(record);
    expect(new TextDecoder().decode(read.files.find(([suffix]) => suffix === '.meta.json')?.[1])).toBe(
      meta(LAKE, 'Jezioro'),
    );
    // A record the page stores over the one made from the folder keeps its revision.
    const relisted = { ...record, fingerprint: 'f'.repeat(64) };
    const keep = { revision: String(record?.revision), suffixes: record?.suffixes };
    expect(await rebuilt.commit([], [{ record: relisted, files: [], keep }])).toBe('committed');
    expect(await storeOf().list()).toEqual([relisted]);
  });

  it('answers changed to a write over files somebody changed by hand, and leaves them', async () => {
    const store = storeOf();
    const lake = wholeMap(LAKE, 'Jezioro');
    await store.commit([], [lake]);
    const edited = meta(LAKE, 'Jezioro poprawione ręcznie');
    await writeFile(join(root, 'Jezioro', `${LAKE}.meta.json`), edited);
    expect(await store.commit([], [metaWrite(LAKE, 'Jezioro', lake.record.revision)])).toBe('changed');
    expect(await readFile(join(root, 'Jezioro', `${LAKE}.meta.json`), 'utf8')).toBe(edited);
    const moved = await revisionOf(store, LAKE);
    expect(moved).not.toBe(lake.record.revision);
    // The same files give the same revision at the next start.
    expect(await revisionOf(storeOf(), LAKE)).toBe(moved);
  });

  it("deletes only the map's own files on a save and a rename, whatever else a person keeps beside them", async () => {
    const store = storeOf();
    const lake = wholeMap(LAKE, 'Jezioro');
    await store.commit([], [lake]);
    const folder = join(root, 'Jezioro');
    await writeFile(join(folder, 'notatki.txt'), 'moje');
    await writeFile(join(folder, 'szkic.png'), 'png');
    await mkdir(join(folder, '.git'));
    await writeFile(join(folder, '.git', 'HEAD'), 'ref');
    const lacking = SUFFIXES.filter((suffix) => suffix !== '.texts.json');
    const write = {
      ...metaWrite(LAKE, 'Jezioro Bodeńskie', lake.record.revision),
      keep: { revision: lake.record.revision, suffixes: lacking.filter((suffix) => suffix !== '.meta.json') },
    };
    expect(await store.commit([], [write])).toBe('committed');
    await store.renameAfterTitle(LAKE);
    const renamed = join(root, 'Jezioro Bodeńskie');
    expect((await readdir(renamed)).sort()).toEqual(
      ['.git', 'notatki.txt', 'szkic.png', ...lacking.map((suffix) => `${LAKE}${suffix}`)].sort(),
    );
    expect(await readFile(join(renamed, '.git', 'HEAD'), 'utf8')).toBe('ref');
  });

  it('takes the next name for a folder somebody made meanwhile, and a failed first save leaves it whole', async () => {
    await mkdir(root, { recursive: true });
    const full = failingDisk(1, true).disk;
    const racing: MapDisk = {
      ...full,
      makeFolder: async (path) => {
        if (path === join(root, 'Jezioro')) {
          await mkdir(path);
          await writeFile(join(path, 'moje.txt'), 'moje');
        }
        await nodeMapDisk.makeFolder(path);
      },
      removeFile: nodeMapDisk.removeFile,
      removeFolder: nodeMapDisk.removeFolder,
    };
    expect(await storeOf(racing).commit([], [wholeMap(LAKE, 'Jezioro')])).toBe('full');
    expect(await readdir(root)).toEqual(['Jezioro']);
    expect(await readdir(join(root, 'Jezioro'))).toEqual(['moje.txt']);
    expect(await storeOf().commit([], [wholeMap(LAKE, 'Jezioro')])).toBe('committed');
    expect((await readdir(root)).sort()).toEqual(['Jezioro', 'Jezioro (2)']);
  });

  it('answers changed to removing a map whose place no longer holds it, and sends nothing to the trash', async () => {
    const store = storeOf();
    await store.commit([], [wholeMap(LAKE, 'Jezioro')]);
    await rm(join(root, 'Jezioro'), { recursive: true });
    await mkdir(join(root, 'Jezioro'));
    await writeFile(join(root, 'Jezioro', 'moje.txt'), 'moje');
    expect(await store.commit([LAKE], [])).toBe('changed');
    expect(trashed).toEqual([]);
    expect(await readdir(join(root, 'Jezioro'))).toEqual(['moje.txt']);
  });

  it('refuses a maps folder too deep for any name, and shortens one that leaves less room', async () => {
    root = join(profile, 'x'.repeat(200 - profile.length), 'Maps');
    await expect(storeOf().commit([], [wholeMap(LAKE, 'Jezioro')])).rejects.toThrow(MapsFolderTooDeep);
    await expect(readdir(root)).rejects.toThrow();
    // 259 = root + 1 + name + 1 + the longest version path, 139 units.
    root = join(profile, 'y'.repeat(100 - profile.length), 'Maps');
    await storeOf().commit([], [wholeMap(LAKE, 'Bardzo długi tytuł mapy z wieloma słowami')]);
    const [folder] = await readdir(root);
    expect(root.length + 1 + String(folder).length + 1 + 139).toBeLessThanOrEqual(259);
    expect(folder).toBe('Bardzo długi');
  });

  it('renames a folder the game named after the title at close, never one a person named', async () => {
    let refuse = true;
    const refusing: MapDisk = {
      ...nodeMapDisk,
      rename: (from, to) =>
        refuse && !from.includes('.saving') && !from.endsWith('.part')
          ? Promise.reject(new Error('busy'))
          : nodeMapDisk.rename(from, to),
    };
    const store = storeOf(refusing);
    const lake = wholeMap(LAKE, 'Jezioro');
    await store.commit([], [lake]);
    await store.commit([], [metaWrite(LAKE, 'Jezioro Bodeńskie', lake.record.revision)]);
    await store.renameAfterTitle(LAKE);
    expect(await readdir(root)).toEqual(['Jezioro']);
    refuse = false;
    await store.renameAfterTitle(LAKE);
    expect(await readdir(root)).toEqual(['Jezioro Bodeńskie']);
    expect((await store.readMap(LAKE)).record?.mapId).toBe(LAKE);

    await store.commit([], [wholeMap(HILL, 'Wzgórze')]);
    await rename(join(root, 'Wzgórze'), join(root, 'Moja kampania'));
    await rm(cache);
    const started = storeOf();
    const hill = (await started.list()).find((record) => record.mapId === HILL);
    await started.commit([], [metaWrite(HILL, 'Wzgórze 2', String(hill?.revision))]);
    await started.renameAfterTitle(HILL);
    expect((await readdir(root)).sort()).toEqual(['Jezioro Bodeńskie', 'Moja kampania']);
  });

  it('keeps the record of a map whose folder somebody renamed by hand, and that name', async () => {
    const store = storeOf();
    const lake = wholeMap(LAKE, 'Jezioro');
    await store.commit([], [lake]);
    await rename(join(root, 'Jezioro'), join(root, 'Moje jezioro'));
    await store.rescan();
    expect(await store.list()).toEqual([lake.record]);
    await store.commit([], [metaWrite(LAKE, 'Jezioro Bodeńskie', lake.record.revision)]);
    await store.renameAfterTitle(LAKE);
    expect(await readdir(root)).toEqual(['Moje jezioro']);
  });

  it('sends a removed map to the system trash with its versions, and keeps one the trash refuses', async () => {
    const lake = wholeMap(LAKE, 'Jezioro');
    const refused = storeOf(nodeMapDisk, () => Promise.reject(new Error('no trash here')));
    await refused.commit([], [lake]);
    await mkdir(join(root, 'Jezioro', 'Versions', 'Auto'), { recursive: true });
    expect(await refused.commit([LAKE], [])).toBe('notTrashed');
    expect(await readdir(root)).toEqual(['Jezioro']);
    expect(await refused.list()).toEqual([lake.record]);

    const store = storeOf();
    expect(await store.commit([LAKE], [])).toBe('committed');
    expect(trashed).toEqual([join(root, 'Jezioro')]);
    expect(await readdir(root)).toEqual([]);
    expect(await store.list()).toEqual([]);
  });

  it('unpacks a dropped zip into a folder of its title, keeping the zip as a version, or leaves it whole', async () => {
    await mkdir(root, { recursive: true });
    const labelled = JSON.parse(meta(LAKE, 'Wielka Kolonizacja', 3));
    labelled.identity.version = { label: '4.0', revision: 3 };
    const files = mapFiles(LAKE, 'Wielka Kolonizacja', 3);
    files.set('.meta.json', encode(JSON.stringify(labelled)));
    await writeFile(join(root, 'od kolegi.zip'), zipOf(LAKE, files));
    const refusing: MapDisk = {
      ...nodeMapDisk,
      rename: (from, to) =>
        from.endsWith('.zip') ? Promise.reject(new Error('busy')) : nodeMapDisk.rename(from, to),
    };
    await expect(storeOf(refusing).unpack(LAKE)).rejects.toThrow('busy');
    expect(await readdir(root)).toEqual(['od kolegi.zip']);

    const store = storeOf();
    expect(await store.unpack(LAKE)).toBe('unpacked');
    expect(await readdir(root)).toEqual(['Wielka Kolonizacja']);
    expect(await readdir(join(root, 'Wielka Kolonizacja', 'Versions'))).toEqual([
      'Wielka Kolonizacja 4.0.zip',
    ]);
    expect(await readFile(join(root, 'Wielka Kolonizacja', `${LAKE}.meta.json`))).toEqual(
      Buffer.from(files.get('.meta.json') as Uint8Array),
    );
    expect(await store.rescan()).toEqual({ zips: [], problems: [] });
    const [record] = await store.list();
    expect(await store.commit([], [metaWrite(LAKE, 'Wielka Kolonizacja', String(record?.revision), 4)])).toBe(
      'committed',
    );

    // A zip of any name is kept under a version's name, which the versions list.
    await writeFile(join(root, 'WZGÓRZE.ZIP'), zipOf(HILL, mapFiles(HILL, 'Wzgórze', 2)));
    await store.rescan();
    expect(await store.unpack(HILL)).toBe('unpacked');
    const versions = await createDesktopVersionStore(store, trash).listVersions(HILL);
    expect(versions.map((version) => version.name)).toEqual(['Wzgórze revision 2.zip']);
  });
});
