import { randomUUID } from 'node:crypto';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  truncate,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAuthorMapStore } from '../../../src/maps/folders/store.js';
import { encode, mapFiles, meta, originalFiles, putFolder, SUFFIXES, zipOf } from '../support.js';

const LAKE = '0b5f3c1e-2d4a-4c6b-8e9f-1a2b3c4d5e6f';
const HILL = '7c9d2e4f-1a3b-4c5d-9e8f-0a1b2c3d4e5f';
/** A whole second, which every file system keeps exactly. */
const A_TIME = 1_700_000_000;
const SPACE = 0x20;

describe('what a person puts into the maps folder', () => {
  let profile: string;
  let root: string;
  let cache: string;
  const storeOf = () => createAuthorMapStore(root, cache, () => Promise.reject(new Error('no trash')));
  const idsOf = async (store: ReturnType<typeof storeOf>) =>
    (await store.list()).map((record) => String(record.mapId)).sort();
  beforeEach(async () => {
    profile = await mkdtemp(join(tmpdir(), 'on-maps-scan-'));
    root = join(profile, 'Maps');
    cache = join(profile, 'maps-folder.json');
    await mkdir(root);
  });
  afterEach(() => rm(profile, { recursive: true, force: true }));

  it('lists a dropped zip and serves its files in place, unpacking nothing', async () => {
    const files = mapFiles(LAKE, 'Mapa od kolegi');
    await writeFile(join(root, 'Mapa od kolegi.zip'), zipOf(LAKE, files));
    const store = storeOf();
    expect(await store.rescan()).toEqual({
      zips: [{ mapId: LAKE, name: 'Mapa od kolegi.zip' }],
      problems: [],
    });
    const [record] = await store.list();
    expect(record).toMatchObject({
      mapId: LAKE,
      source: 'editor',
      index: { name: { eng: 'Mapa od kolegi' } },
    });
    expect(await store.readFile(LAKE, '.meta.json')).toEqual(files.get('.meta.json'));
    expect(await readdir(root)).toEqual(['Mapa od kolegi.zip']);
    // A write of the zip's files is refused; the page's own record over its files is kept.
    const keep = { revision: String(record?.revision), suffixes: [...SUFFIXES] };
    const others = SUFFIXES.filter((suffix) => suffix !== '.meta.json');
    const rewrite = {
      record: { ...record, revision: randomUUID() },
      files: [['.meta.json', encode('{}')]],
      keep: { ...keep, suffixes: others },
    };
    expect(await store.commit([], [rewrite])).toBe('changed');
    const relisted = { ...record, fingerprint: 'f'.repeat(64) };
    expect(await store.commit([], [{ record: relisted, files: [], keep }])).toBe('committed');
    expect(await store.list()).toEqual([relisted]);
  });

  it('plays a dropped map under its id only when an editor gave it', async () => {
    await writeFile(
      join(root, 'slug.zip'),
      zipOf('wielka_kolonizacja', mapFiles('wielka_kolonizacja', 'Slug')),
    );
    await putFolder(join(root, 'Oryginał'), await originalFiles(HILL), HILL);
    const store = storeOf();
    expect((await store.rescan()).problems).toEqual([
      { name: 'Oryginał', reason: 'foreignId' },
      { name: 'slug.zip', reason: 'foreignId' },
    ]);
    expect(await store.list()).toEqual([]);
  });

  it('plays one place of a map, a folder before a zip, and keeps the place that held it', async () => {
    await putFolder(join(root, 'Jezioro'), mapFiles(LAKE, 'Jezioro'), LAKE);
    await writeFile(join(root, 'Jezioro.zip'), zipOf(LAKE, mapFiles(LAKE, 'Jezioro')));
    await putFolder(join(root, 'B wzgórze'), mapFiles(HILL, 'Wzgórze', 2), HILL);
    await putFolder(join(root, 'C wzgórze'), mapFiles(HILL, 'Wzgórze', 3), HILL);
    const store = storeOf();
    const { problems } = await store.rescan();
    // Of two folders the higher revision wins; the zip of the same files is an identical copy.
    expect(problems).toEqual([
      { name: 'B wzgórze', reason: 'sameMap', sameAs: 'C wzgórze', comparison: 'older' },
      { name: 'Jezioro.zip', reason: 'sameMap', sameAs: 'Jezioro', comparison: 'identical' },
    ]);
    expect(await idsOf(store)).toEqual([LAKE, HILL].sort());
    // A third copy at a higher revision does not take the map from its holder, nor does a new start.
    await putFolder(join(root, 'A wzgórze'), mapFiles(HILL, 'Wzgórze', 4), HILL);
    expect((await store.rescan()).problems.filter((problem) => problem.name === 'A wzgórze')).toEqual([
      { name: 'A wzgórze', reason: 'sameMap', sameAs: 'C wzgórze', comparison: 'newer' },
    ]);
    expect((await storeOf().rescan()).problems.map((problem) => problem.name)).toEqual([
      'A wzgórze',
      'B wzgórze',
      'Jezioro.zip',
    ]);
  });

  it('names each entry it cannot use and why, a broken document with its file and line', async () => {
    await writeFile(join(root, 'notatki.txt'), 'x');
    await mkdir(join(root, 'Pusty'));
    await writeFile(join(root, 'zepsuty.zip'), 'PK not a zip');
    await writeFile(join(root, 'ogromny.zip'), '');
    await truncate(join(root, 'ogromny.zip'), MAX_MAP_ZIP_BYTES + 1);
    await symlink(join(profile, 'gdzieś'), join(root, 'dowiązanie'));
    const twice = mapFiles(LAKE, 'Dwie');
    await putFolder(join(root, 'Dwie mapy'), twice, LAKE);
    await writeFile(join(root, 'Dwie mapy', `${HILL}.meta.json`), meta(HILL, 'Druga'));
    const broken = mapFiles(HILL, 'Zepsuta');
    broken.set('.texts.json', encode('{\n  "header": {\n    "document": "texts",\n    oops\n'));
    await putFolder(join(root, 'Zepsuta'), broken, HILL);
    const MOOR = 'a8f3e2d1-4b5c-4d6e-8f7a-9b0c1d2e3f4a';
    const lacking = mapFiles(MOOR, 'Bez terenu');
    lacking.delete('.terrain.json');
    await putFolder(join(root, 'Bez terenu'), lacking, MOOR);
    // A map's versions are never read: a broken zip there names no problem.
    const GOOD = 'c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f';
    await putFolder(join(root, 'Dobra'), mapFiles(GOOD, 'Dobra'), GOOD);
    await mkdir(join(root, 'Dobra', 'Versions', 'Auto'), { recursive: true });
    await writeFile(join(root, 'Dobra', 'Versions', 'Auto', 'zła.zip'), 'nope');
    await writeFile(join(root, '.DS_Store'), 'x');

    const store = storeOf();
    expect((await store.rescan()).problems).toEqual([
      { name: 'Bez terenu', reason: 'missingFile', file: `${MOOR}.terrain.json` },
      { name: 'Dwie mapy', reason: 'severalMaps' },
      { name: 'Pusty', reason: 'notMap' },
      { name: 'Zepsuta', reason: 'json', file: `${HILL}.texts.json`, line: 4, column: 5 },
      { name: 'dowiązanie', reason: 'link', file: null },
      { name: 'notatki.txt', reason: 'notMap' },
      { name: 'ogromny.zip', reason: 'tooLarge', file: null },
      { name: 'zepsuty.zip', reason: 'damaged' },
    ]);
    expect(await idsOf(store)).toEqual([GOOD]);
    // Nothing the game cannot read is written to or taken away.
    expect(await readFile(join(root, 'Zepsuta', `${HILL}.texts.json`), 'utf8')).toContain('oops');
    expect(await readdir(join(root, 'Dobra', 'Versions', 'Auto'))).toEqual(['zła.zip']);
  });

  it('finishes no journal outside a map folder and none it did not write, and lists the map back once it goes', async () => {
    const hostile = JSON.stringify({ renames: [], removes: ['Versions', 'Notatki'] });
    const dropped = join(root, 'Od kolegi');
    await mkdir(join(dropped, 'Versions'), { recursive: true });
    await mkdir(join(dropped, 'Notatki'));
    await writeFile(join(dropped, '.saving.json'), hostile);
    await writeFile(join(dropped, '.saving-0123456789ab'), 'x');
    const lake = join(root, 'Jezioro');
    await putFolder(lake, mapFiles(LAKE, 'Jezioro'), LAKE);
    await mkdir(join(lake, 'Versions'));
    await writeFile(join(lake, '.saving.json'), hostile);
    const store = storeOf();
    expect((await store.rescan()).problems).toEqual([
      { name: 'Jezioro', reason: 'journal' },
      { name: 'Od kolegi', reason: 'notMap' },
    ]);
    expect((await readdir(dropped)).sort()).toEqual([
      '.saving-0123456789ab',
      '.saving.json',
      'Notatki',
      'Versions',
    ]);
    expect(await readFile(join(lake, '.saving.json'), 'utf8')).toBe(hostile);
    expect(await readdir(join(lake, 'Versions'))).toEqual([]);
    expect(await store.list()).toEqual([]);
    await rm(join(lake, '.saving.json'));
    expect((await store.rescan()).problems).toEqual([{ name: 'Od kolegi', reason: 'notMap' }]);
    expect(await idsOf(store)).toEqual([LAKE]);
  });

  it('passes over an older installed store left in the folder, and names a lone manifest folder', async () => {
    await mkdir(join(root, 'files', 'generation'), { recursive: true });
    await writeFile(join(root, 'installed.json'), '{}');
    await putFolder(join(root, 'Jezioro'), mapFiles(LAKE, 'Jezioro'), LAKE);
    const store = storeOf();
    expect((await store.rescan()).problems).toEqual([]);
    expect(await idsOf(store)).toEqual([LAKE]);
    await rm(join(root, 'installed.json'));
    await mkdir(join(root, 'installed.json'));
    expect((await store.rescan()).problems).toEqual([
      { name: 'files', reason: 'notMap' },
      { name: 'installed.json', reason: 'notMap' },
    ]);
  });

  it('takes a hand edit at the next scan, lists a broken one with its line, and takes the map back once fixed', async () => {
    await putFolder(join(root, 'Jezioro'), mapFiles(LAKE, 'Jezioro'), LAKE);
    const store = storeOf();
    const [before] = await store.list();
    const metaPath = join(root, 'Jezioro', `${LAKE}.meta.json`);
    await writeFile(metaPath, meta(LAKE, 'Jezioro poprawione', 2));
    await store.rescan();
    const [edited] = await store.list();
    expect(edited?.revision).not.toBe(before?.revision);
    expect(edited?.index).toMatchObject({ name: { eng: 'Jezioro poprawione' } });

    const good = await readFile(metaPath, 'utf8');
    await writeFile(metaPath, good.replace('"revision": 2', '"revision": 2,,'));
    const { problems } = await store.rescan();
    expect(problems).toEqual([
      {
        name: 'Jezioro',
        reason: 'json',
        file: `${LAKE}.meta.json`,
        line: expect.any(Number),
        column: expect.any(Number),
      },
    ]);
    const [problem] = problems;
    const line = good.split('\n').findIndex((text) => text.includes('"revision": 2')) + 1;
    expect(problem).toMatchObject({ line });
    expect(await store.list()).toEqual([]);
    expect(await store.readMap(LAKE)).toEqual({ record: null, files: [] });

    await writeFile(metaPath, good.replace('"title": {', '"title": 7, "x": {'));
    expect((await store.rescan()).problems).toEqual([
      { name: 'Jezioro', reason: 'document', file: `${LAKE}.meta.json`, path: expect.any(String) },
    ]);
    await writeFile(metaPath, good);
    expect((await store.rescan()).problems).toEqual([]);
    expect(await idsOf(store)).toEqual([LAKE]);
  });

  it('drops a map whose folder went at the next scan, and answers changed to a save over it', async () => {
    await putFolder(join(root, 'Jezioro'), mapFiles(LAKE, 'Jezioro'), LAKE);
    const store = storeOf();
    const [record] = await store.list();
    await rm(join(root, 'Jezioro'), { recursive: true });
    const save = {
      record: { ...record, revision: randomUUID() },
      files: [['.meta.json', encode(meta(LAKE, 'Jezioro', 2))]],
      keep: {
        revision: String(record?.revision),
        suffixes: SUFFIXES.filter((suffix) => suffix !== '.meta.json'),
      },
    };
    expect(await store.commit([], [save])).toBe('changed');
    expect(await readdir(root)).toEqual([]);
    await store.rescan();
    expect(await store.list()).toEqual([]);
  });

  it('reads an entry again whole when a file changed under the same size and time', async () => {
    await putFolder(join(root, 'Jezioro'), mapFiles(LAKE, 'Jezioro'), LAKE);
    const metaPath = join(root, 'Jezioro', `${LAKE}.meta.json`);
    await utimes(metaPath, A_TIME, A_TIME);
    const store = storeOf();
    const [before] = await store.list();
    await writeFile(metaPath, meta(LAKE, 'Jeziorx'));
    await utimes(metaPath, A_TIME, A_TIME);
    const read = await store.readMap(LAKE);
    expect(read.record?.index).toMatchObject({ name: { eng: 'Jeziorx' } });
    expect(read.record?.revision).not.toBe(before?.revision);
    const metaRead = read.files.find(([suffix]) => suffix === '.meta.json')?.[1];
    expect(new TextDecoder().decode(metaRead)).toBe(meta(LAKE, 'Jeziorx'));
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'tries an entry the disk refused to read at every scan, though its sizes and times stay',
    async () => {
      const zip = join(root, 'Jezioro.zip');
      await writeFile(zip, zipOf(LAKE, mapFiles(LAKE, 'Jezioro')));
      await chmod(zip, 0);
      const store = storeOf();
      try {
        expect((await store.rescan()).problems).toEqual([{ name: 'Jezioro.zip', reason: 'unreadable' }]);
      } finally {
        await chmod(zip, 0o644);
      }
      expect(await store.rescan()).toEqual({ zips: [{ mapId: LAKE, name: 'Jezioro.zip' }], problems: [] });
      expect(await idsOf(store)).toEqual([LAKE]);
    },
  );

  it('lists a maps folder that is a link as one problem and serves no map from it', async () => {
    const elsewhere = join(profile, 'gdzie indziej');
    await putFolder(join(elsewhere, 'Jezioro'), mapFiles(LAKE, 'Jezioro'), LAKE);
    await rm(root, { recursive: true });
    await symlink(elsewhere, root);
    const store = storeOf();
    expect(await store.rescan()).toEqual({
      zips: [],
      problems: [{ name: 'Maps', reason: 'link', file: null }],
    });
    expect(await store.list()).toEqual([]);
    expect(await store.shownFolder()).toBe(root);
    expect(await readdir(join(elsewhere, 'Jezioro'))).toHaveLength(SUFFIXES.length);
  });

  it('reads no entry again whose files keep their sizes and times', async () => {
    await putFolder(join(root, 'Jezioro'), mapFiles(LAKE, 'Jezioro'), LAKE);
    await writeFile(join(root, 'Wzgórze.zip'), zipOf(HILL, mapFiles(HILL, 'Wzgórze')));
    const swapped = [join(root, 'Jezioro', `${LAKE}.meta.json`), join(root, 'Wzgórze.zip')];
    for (const path of swapped) await utimes(path, A_TIME, A_TIME);
    const store = storeOf();
    const first = await store.list();
    // Bytes swapped under the same size and time are not seen: neither entry is read again.
    for (const path of swapped) {
      await writeFile(path, Buffer.alloc((await stat(path)).size, SPACE));
      await utimes(path, A_TIME, A_TIME);
    }
    await store.rescan();
    expect(await store.list()).toEqual(first);
    expect(await storeOf().list()).toEqual(first);
  });
});
