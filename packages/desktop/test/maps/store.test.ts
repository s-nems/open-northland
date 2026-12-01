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
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_STORED_MAP_FILES } from '@open-northland/data/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MapDisk, nodeMapDisk } from '../../src/maps/disk.js';
import {
  FIRST_OWN_MAPS_MANIFEST_VERSION,
  FIRST_SOURCE_MANIFEST_VERSION,
  MANIFEST_VERSION,
  MAX_MANIFEST_BYTES,
  MAX_OLDER_ENTRIES,
} from '../../src/maps/manifest.js';
import { createDesktopMapStore } from '../../src/maps/store.js';

/** A menu picture named by its asset id, as the app's store names one. */
const PICTURE = '.asset-0123456789abcdef.png';

const encode = (text: string) => new TextEncoder().encode(text);

const pack = (mapId: string, text: string) => ({
  record: { mapId, revision: randomUUID() },
  files: [['.json', encode(text)]] as const,
});

type Files = readonly (readonly [string, Uint8Array])[];
type Store = ReturnType<typeof createDesktopMapStore>;

/** A map with a terrain, a script and a picture, every file holding its own text. */
function fullPack(mapId: string, text: string) {
  return {
    record: { mapId, revision: randomUUID() },
    files: [
      ['.json', encode(`${text} terrain`)],
      ['.script.json', encode(`${text} script`)],
      [PICTURE, encode(`${text} picture`)],
    ] as Files,
  };
}

/** `files` with the script replaced: what a one-document write stores. */
const withScript = (files: Files, text: string): Files =>
  files.map(([suffix, bytes]) => [suffix, suffix === '.script.json' ? encode(text) : bytes] as const);

const byName = (files: Files) => new Map(files.map(([suffix, bytes]) => [suffix, [...bytes]]));

const fullDisk = () => Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });

/** The real disk, failing its `step`-th change with a full disk. A failing `create` leaves the first
 *  half of its file, as a disk filling up part way does. After a crash every later change fails too,
 *  so the store cannot clean up behind it. */
function failingDisk(step: number, crash: boolean) {
  let calls = 0;
  const fails = () => {
    calls++;
    return calls === step || (crash && calls > step);
  };
  const guard =
    <A extends unknown[]>(change: (...args: A) => Promise<void>) =>
    (...args: A): Promise<void> =>
      fails() ? Promise.reject(fullDisk()) : change(...args);
  const disk: MapDisk = {
    mkdir: guard(nodeMapDisk.mkdir),
    create: async (path, data) => {
      if (!fails()) return nodeMapDisk.create(path, data);
      if (calls === step)
        await writeFile(
          path,
          typeof data === 'string' ? data.slice(0, data.length / 2) : data.subarray(0, data.byteLength / 2),
          {
            flag: 'wx',
          },
        );
      throw fullDisk();
    },
    link: guard(nodeMapDisk.link),
    copy: guard(nodeMapDisk.copy),
    rename: guard(nodeMapDisk.rename),
    flushFolder: guard(nodeMapDisk.flushFolder),
    remove: guard(nodeMapDisk.remove),
  };
  return { disk, calls: () => calls };
}

/** The generation folders on disk. */
async function generations(root: string): Promise<string[]> {
  return (await readdir(join(root, 'files'))).sort();
}

/** What lies in the store's folder beside the manifest on disk and the generations it names. */
/** The manifest the store last published, as the file holds it. */
async function readManifestFile(root: string): Promise<{
  readonly maps: readonly { readonly mapId: string; readonly folder: string }[];
  readonly unreadable: readonly string[];
}> {
  return JSON.parse(await readFile(join(root, 'installed.json'), 'utf8'));
}

async function leftovers(root: string): Promise<string[]> {
  const entries: string[] = await readdir(root).catch((): string[] => []);
  const manifest = entries.includes('installed.json')
    ? (JSON.parse(await readFile(join(root, 'installed.json'), 'utf8')) as {
        maps: { folder: string }[];
        sources: { folder: string }[];
        unreadable: string[];
      })
    : { maps: [], sources: [], unreadable: [] };
  const named = new Set([
    ...[...manifest.maps, ...manifest.sources].map((item) => item.folder),
    ...manifest.unreadable,
  ]);
  const folders: string[] = await readdir(join(root, 'files')).catch((): string[] => []);
  return [
    ...entries.filter((entry) => entry !== 'files' && entry !== 'installed.json'),
    ...folders.filter((folder) => !named.has(folder)).map((folder) => `files/${folder}`),
  ];
}

describe('desktop installed packs', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'on-map-store-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("keeps a later map format's documents, and reads its manifest with them beside every other map", async () => {
    const later = {
      record: { mapId: 'later', revision: randomUUID() },
      files: [
        ['.ground.json', encode('terrain')],
        ['.meta.json', encode('meta')],
        ['.rules.json', encode('rules')],
        ['.sub-cave.rules.json', encode('cave rules')],
        ['.asset-0123456789abcdef.avif', encode('picture')],
      ] as Files,
    };
    const store = createDesktopMapStore(root);
    expect(await store.commit([], [later, pack('cn-a', 'other')])).toBe('committed');
    const restarted = createDesktopMapStore(root);
    expect((await restarted.list()).map((record) => record.mapId).sort()).toEqual(['cn-a', 'later']);
    expect(byName((await restarted.readMap('later')).files)).toEqual(byName(later.files));
    expect(await restarted.unreadableCopies()).toBe(0);
  });

  it.each([
    ['with no files', { suffixes: [] }],
    ['naming its folder in capitals', null],
    ['naming no folder at all', { folder: 42 }],
  ] as const)(
    'passes over a damaged entry %s, lists every other map and keeps its files',
    async (_, damage) => {
      await createDesktopMapStore(root).commit([], [pack('cn-a', 'one'), pack('cn-b', 'two')]);
      const manifest = await readManifestFile(root);
      const entry = manifest.maps.find((item) => item.mapId === 'cn-a');
      if (entry === undefined) throw new Error('the map is not in the manifest');
      const damaged = { ...entry, ...(damage ?? { folder: entry.folder.toUpperCase() }) };
      await writeFile(
        join(root, 'installed.json'),
        JSON.stringify({ ...manifest, maps: manifest.maps.map((item) => (item === entry ? damaged : item)) }),
      );
      const restarted = createDesktopMapStore(root);
      expect((await restarted.list()).map((record) => record.mapId)).toEqual(['cn-b']);
      expect(await restarted.unreadableCopies()).toBe(1);
      expect(await readdir(join(root, 'files', entry.folder))).toEqual(['cn-a.json']);
      // A commit after the restart keeps the folder on disk and in the manifest, unread.
      expect(await restarted.commit([], [pack('cn-c', 'three')])).toBe('committed');
      expect((await restarted.list()).map((record) => record.mapId).sort()).toEqual(['cn-b', 'cn-c']);
      expect(await readdir(join(root, 'files', entry.folder))).toEqual(['cn-a.json']);
      expect((await readManifestFile(root)).unreadable).toEqual([entry.folder]);
      expect(await createDesktopMapStore(root).unreadableCopies()).toBe(1);
    },
  );

  it('publishes a whole pack and its records, survives restart, and removes it', async () => {
    const store = createDesktopMapStore(root);
    const first = pack('cn-a', 'old');
    expect(await store.commit([], [first])).toBe('committed');
    const snapshot = await store.readMap('cn-a');
    expect(await store.readFile('cn-a', '.json')).toEqual(first.files[0][1]);
    expect(await store.readFile('cn-a', PICTURE)).toBeNull();
    expect(() => store.readFile('cn-a', '/../escape')).toThrow(/suffix/);
    const second = pack('cn-a', 'new');
    const other = pack('cn-b', 'other');
    await store.commit(['cn-a'], [second, other]);
    expect(snapshot.files).toEqual(first.files);
    const restarted = createDesktopMapStore(root);
    expect(await restarted.list()).toEqual([second.record, other.record]);
    expect((await restarted.readMap('cn-a')).files).toEqual(second.files);
    expect(await readdir(join(root, 'files'))).toHaveLength(2);
    await restarted.commit(['cn-a', 'cn-b'], []);
    expect(await restarted.list()).toEqual([]);
    expect(await readdir(join(root, 'files'))).toEqual([]);
  });

  it("keeps a sub-map's documents beside the map's across a restart", async () => {
    const map = pack('cn-a', 'terrain');
    const subMap = encode('sub-map terrain');
    await createDesktopMapStore(root).commit(
      [],
      [{ ...map, files: [...map.files, ['.sub-s1.json', subMap]] }],
    );
    const restarted = createDesktopMapStore(root);
    expect(await restarted.readFile('cn-a', '.sub-s1.json')).toEqual(subMap);
    expect((await restarted.readMap('cn-a')).files.map(([suffix]) => suffix)).toEqual([
      '.json',
      '.sub-s1.json',
    ]);
  });

  it('reads a thumbnail without opening unrelated terrain files', async () => {
    const store = createDesktopMapStore(root);
    const map = pack('cn-a', 'terrain');
    const png = new Uint8Array([137, 80, 78, 71]);
    await store.commit([], [{ ...map, files: [...map.files, [PICTURE, png]] }]);
    const [folder] = await readdir(join(root, 'files'));
    if (folder === undefined) throw new Error('Missing installed generation');
    await rm(join(root, 'files', folder, 'cn-a.json'));
    expect(await store.readFile('cn-a', PICTURE)).toEqual(png);
    await expect(store.readMap('cn-a')).rejects.toThrow();
  });

  it('writes one document and keeps the same files on disk for the others', async () => {
    const store = createDesktopMapStore(root);
    const old = fullPack('cn-a', 'old');
    await store.commit([], [old]);
    const [before] = await generations(root);
    const kept = ['.json', PICTURE];
    const inodes = async (folder: string | undefined) =>
      Promise.all(
        kept.map(
          async (suffix) =>
            (await stat(join(root, 'files', String(folder), `cn-a${suffix}`), { bigint: true })).ino,
        ),
      );
    const linked = await inodes(before);
    const record = { mapId: 'cn-a', revision: randomUUID() };
    const script = encode('new script');
    expect(
      await store.commit(
        [],
        [
          {
            record,
            files: [['.script.json', script]],
            keep: { revision: old.record.revision, suffixes: kept },
          },
        ],
      ),
    ).toBe('committed');
    const restarted = createDesktopMapStore(root);
    const stored = await restarted.readMap('cn-a');
    expect(stored.record).toEqual(record);
    expect(byName(stored.files)).toEqual(byName(withScript(old.files, 'new script')));
    const [after, ...others] = await generations(root);
    expect(others).toEqual([]);
    expect(after).not.toBe(before);
    expect(await inodes(after)).toEqual(linked);
  });

  it('keeps the other files by copy on a file system without hard links', async () => {
    const old = fullPack('cn-a', 'old');
    await createDesktopMapStore(root).commit([], [old]);
    const noLinks: MapDisk = {
      ...nodeMapDisk,
      link: async () => {
        throw Object.assign(new Error('ENOTSUP: operation not supported'), { code: 'ENOTSUP' });
      },
    };
    const record = { mapId: 'cn-a', revision: randomUUID() };
    await createDesktopMapStore(root, noLinks).commit(
      [],
      [
        {
          record,
          files: [['.script.json', encode('new script')]],
          keep: { revision: old.record.revision, suffixes: ['.json', PICTURE] },
        },
      ],
    );
    const stored = await createDesktopMapStore(root).readMap('cn-a');
    expect(byName(stored.files)).toEqual(byName(withScript(old.files, 'new script')));
  });

  it('refuses a write against another revision or a file the stored map lacks, and keeps the map whole', async () => {
    const store = createDesktopMapStore(root);
    const old = fullPack('cn-a', 'old');
    await store.commit([], [old]);
    const write = (revision: string, suffixes: readonly string[], drop: string[] = []) =>
      store.commit(drop, [
        {
          record: { mapId: 'cn-a', revision: randomUUID() },
          files: [['.script.json', encode('new script')]],
          keep: { revision, suffixes },
        },
      ]);
    expect(await write(randomUUID(), ['.json'])).toBe('changed');
    expect(await write(old.record.revision, ['.json', '.texts.json'])).toBe('changed');
    expect(await write(old.record.revision, ['.json'], ['cn-a'])).toBe('changed');
    expect(() => write(old.record.revision, ['.json', '/../escape'])).toThrow(/suffix/);
    expect(() => write(old.record.revision, ['.json', '.script.json'])).toThrow(/Duplicate/);
    expect(() => write('not-a-revision', ['.json'])).toThrow(/kept/);
    const restarted = createDesktopMapStore(root);
    expect((await restarted.readMap('cn-a')).record).toEqual(old.record);
    expect(byName((await restarted.readMap('cn-a')).files)).toEqual(byName(old.files));
    expect(await generations(root)).toHaveLength(1);
  });

  it('serializes concurrent replacements and validates the complete batch before changing disk', async () => {
    const store = createDesktopMapStore(root);
    const a = pack('cn-a', 'a');
    const b = pack('cn-b', 'b');
    await Promise.all([store.commit([], [a]), store.commit([], [b])]);
    expect(await store.list()).toEqual([a.record, b.record]);
    expect(() => store.commit(['../escape'], [])).toThrow(/map id/);
    expect(() => store.commit([], [a, a])).toThrow(/Duplicate/);
    expect(() => store.commit([], [{ ...a, files: [['/escape.json', new Uint8Array([1])]] }])).toThrow(
      /suffix/,
    );
    expect(await store.list()).toEqual([a.record, b.record]);
  });

  it('refuses a map of more files than the format holds, its kept files counted', async () => {
    const store = createDesktopMapStore(root);
    const old = pack('cn-a', 'old');
    await store.commit([], [old]);
    const HEX_DIGITS = 16;
    const pictures = (count: number) =>
      Array.from(
        { length: count },
        (_, i) => [`.asset-${i.toString(16).padStart(HEX_DIGITS, '0')}.png`, encode(`${i}`)] as const,
      );
    const map = (files: Files, keep?: { revision: string; suffixes: string[] }) => ({
      record: { mapId: 'cn-a', revision: randomUUID() },
      files,
      ...(keep === undefined ? {} : { keep }),
    });
    expect(() => store.commit([], [map(pictures(MAX_STORED_MAP_FILES + 1))])).toThrow(/too many files/);
    const kept = { revision: old.record.revision, suffixes: ['.json'] };
    expect(() => store.commit([], [map(pictures(MAX_STORED_MAP_FILES), kept)])).toThrow(/too many files/);
    expect(byName((await store.readMap('cn-a')).files)).toEqual(byName(old.files));
  });
});

describe('a failure at any step of a commit', () => {
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
  });

  /**
   * Fails each change of `commit` in turn, once as a refused write and once as a crash, over a store
   * `seed` filled, until a commit makes fewer changes than the step. After each, a restarted store must
   * hold `stored` of either the old or the new state and nothing its manifest does not name, and the
   * outcome must say which. A missing flush passes: only a power cut would show it.
   */
  async function everyStep<T>(options: {
    readonly seed: (store: Store) => Promise<unknown>;
    readonly commit: (store: Store) => Promise<unknown>;
    readonly stored: (store: Store) => Promise<T>;
    readonly before: T;
    readonly after: T;
  }): Promise<number> {
    for (let step = 1; ; step++) {
      let calls = 0;
      for (const crash of [false, true]) {
        const profile = await mkdtemp(join(tmpdir(), 'on-map-store-step-'));
        roots.push(profile);
        const root = join(profile, 'maps');
        await options.seed(createDesktopMapStore(root));
        const failing = failingDisk(step, crash);
        const outcome = await options.commit(createDesktopMapStore(root, failing.disk));
        calls = failing.calls();
        const label = `step ${step}${crash ? ', crash' : ''}`;
        expect(calls < step ? ['committed'] : ['committed', 'full'], label).toContain(outcome);
        // A refused write cleans up at once; a crash leaves its folders to the next start.
        if (!crash && outcome === 'full') expect(await leftovers(root), label).toEqual([]);
        const restarted = createDesktopMapStore(root);
        expect(await options.stored(restarted), label).toEqual(
          outcome === 'committed' ? options.after : options.before,
        );
        expect(await leftovers(root), label).toEqual([]);
      }
      if (calls < step) return step - 1;
    }
  }

  it('leaves a one-document write wholly old or wholly new, and a full disk answers full', async () => {
    const old = fullPack('cn-a', 'old');
    const record = { mapId: 'cn-a', revision: randomUUID() };
    const steps = await everyStep({
      seed: (store) => store.commit([], [old]),
      commit: (store) =>
        store.commit(
          [],
          [
            {
              record,
              files: [['.script.json', encode('new script')]],
              keep: { revision: old.record.revision, suffixes: ['.json', PICTURE] },
            },
          ],
        ),
      stored: async (store) => {
        const map = await store.readMap('cn-a');
        return { record: map.record, files: byName(map.files) };
      },
      before: { record: old.record, files: byName(old.files) },
      after: { record, files: byName(withScript(old.files, 'new script')) },
    });
    // A folder, one written file, two kept, the manifest, its rename and the old folder's removal.
    expect(steps).toBeGreaterThanOrEqual(6);
  });

  it('leaves the first commit on an empty profile either absent or whole, never a lost manifest', async () => {
    const map = fullPack('cn-a', 'first');
    // A folder found without a manifest is kept unread; a crash of the first commit leaves none.
    const state = async (store: Store) => {
      const stored = await store.readMap('cn-a');
      return { record: stored.record, files: byName(stored.files), unread: await store.unreadableCopies() };
    };
    await everyStep({
      seed: async () => undefined,
      commit: (store) => store.commit([], [map]),
      stored: state,
      before: { record: null, files: new Map(), unread: 0 },
      after: { record: map.record, files: byName(map.files), unread: 0 },
    });
  });

  it('leaves a local map and its source wholly old or wholly new', async () => {
    const source = (bytes: number[]) => ({
      record: {
        kind: 'local-source',
        version: 1,
        entryId: 'user-test',
        name: 'test.zip',
        fingerprint: 'a'.repeat(64),
        size: bytes.length,
        maps: [{ folder: 'test', mapId: 'user-test-1' }],
      },
      input: { kind: 'archive' as const, name: 'test.zip', bytes: new Uint8Array(bytes) },
    });
    const oldMap = pack('user-test-1', 'old');
    const newMap = pack('user-test-1', 'new');
    const state = async (store: Store) => {
      const map = await store.readMap('user-test-1');
      return { record: map.record, files: byName(map.files), source: await store.readSource('user-test') };
    };
    await everyStep({
      seed: (store) => store.commit([], [oldMap], { drop: [], put: source([1, 2, 3]) }),
      commit: (store) =>
        store.commit(['user-test-1'], [newMap], { drop: ['user-test'], put: source([4, 5, 6]) }),
      stored: state,
      before: { record: oldMap.record, files: byName(oldMap.files), source: source([1, 2, 3]) },
      after: { record: newMap.record, files: byName(newMap.files), source: source([4, 5, 6]) },
    });
  });
});

it('guards stale rebuilds of a local source and removes it with its maps', async () => {
  const root = await mkdtemp(join(tmpdir(), 'on-desktop-source-'));
  try {
    const store = createDesktopMapStore(root);
    const source = {
      record: {
        kind: 'local-source',
        version: 1,
        entryId: 'user-test',
        name: 'test.zip',
        fingerprint: 'a'.repeat(64),
        size: 3,
        maps: [{ folder: 'test', mapId: 'user-test-1' }],
      },
      input: { kind: 'archive', name: 'test.zip', bytes: new Uint8Array([1, 2, 3]) },
    };
    const original = pack('user-test-1', 'old');
    await store.commit([], [original], { drop: [], put: source });
    expect(await createDesktopMapStore(root).readSource('user-test')).toEqual(source);
    expect(await store.list()).toEqual([original.record, source.record]);
    await expect(
      store.commit([], [], { drop: [], expected: { ...source.record, fingerprint: 'b'.repeat(64) } }),
    ).rejects.toThrow(/changed/);
    await store.commit(['user-test-1'], [], { drop: ['user-test'] });
    expect(await store.readSource('user-test')).toBeNull();
    expect(await readdir(join(root, 'files'))).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/** What a crash leaves beside a stored map: a staged generation and a partial manifest. */
async function crashLeftovers(root: string): Promise<string> {
  await createDesktopMapStore(root).commit([], [pack('cn-a', 'old')]);
  const staged = randomUUID();
  await mkdir(join(root, 'files', staged));
  await writeFile(join(root, 'installed.json.partial'), '{');
  return staged;
}

/** The real disk, refusing the first removal of the partial manifest as a held file is refused. */
function refusingPartialOnce(remove: MapDisk['remove'] = nodeMapDisk.remove): MapDisk {
  let refused = false;
  return {
    ...nodeMapDisk,
    remove: async (path) => {
      if (refused || !path.endsWith('installed.json.partial')) return remove(path);
      refused = true;
      throw Object.assign(new Error('EPERM: operation not permitted, unlink'), { code: 'EPERM' });
    },
  };
}

it('finishes the cleanup of the first read before the queue moves on, even when the partial manifest stays', async () => {
  const root = await mkdtemp(join(tmpdir(), 'on-desktop-stale-partial-'));
  try {
    const staged = await crashLeftovers(root);
    // The staged generation's removal waits until the test lets it go.
    let release = () => {};
    const removal = new Promise<void>((resolve) => {
      release = resolve;
    });
    let removing = false;
    const disk = refusingPartialOnce(async (path) => {
      if (path.endsWith(staged)) {
        removing = true;
        await removal;
      }
      return nodeMapDisk.remove(path);
    });
    const listed = createDesktopMapStore(root, disk)
      .list()
      .then(() => 'listed');
    await vi.waitFor(() => expect(removing).toBe(true), { interval: 1 });
    expect(await Promise.race([listed, Promise.resolve('waiting for cleanup')])).toBe('waiting for cleanup');
    release();
    expect(await listed).toBe('listed');
    expect(await generations(root)).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('removes a partial manifest the first read could not, so the commit after it succeeds', async () => {
  const root = await mkdtemp(join(tmpdir(), 'on-desktop-stale-partial-'));
  try {
    await crashLeftovers(root);
    const map = pack('cn-a', 'new');
    expect(await createDesktopMapStore(root, refusingPartialOnce()).commit(['cn-a'], [map])).toBe(
      'committed',
    );
    expect((await createDesktopMapStore(root).readMap('cn-a')).record).toEqual(map.record);
    expect(await leftovers(root)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('cleans a refused commit over an older manifest, so the next commit succeeds', async () => {
  for (const version of [3, 4]) {
    const root = await mkdtemp(join(tmpdir(), 'on-desktop-older-refused-'));
    try {
      const older = randomUUID();
      await mkdir(join(root, 'files', older), { recursive: true });
      await writeFile(
        join(root, 'installed.json'),
        JSON.stringify({ version, maps: [{ invalid: 'old schema must not be interpreted' }], sources: [] }),
      );
      const refused: MapDisk = {
        ...nodeMapDisk,
        rename: async () => {
          throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
        },
      };
      await expect(
        createDesktopMapStore(root, refused).commit([], [pack('cn-a', 'refused')]),
      ).rejects.toThrow(/EPERM/);
      expect((await readdir(root)).sort()).toEqual(['files', 'installed.json']);
      expect(await readdir(join(root, 'files'))).toEqual([older]);
      // A crash between the partial manifest and its rename leaves the partial; the next start removes it.
      await writeFile(join(root, 'installed.json.partial'), '{');
      const map = pack('cn-a', 'stored');
      expect(await createDesktopMapStore(root).commit([], [map])).toBe('committed');
      expect((await createDesktopMapStore(root).readMap('cn-a')).record).toEqual(map.record);
      expect((await readdir(root)).sort()).toEqual(['files', 'installed.json']);
      expect(await readdir(join(root, 'files'))).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

it('reads no maps of an older manifest and installs again, but refuses a newer or damaged one', async () => {
  const root = await mkdtemp(join(tmpdir(), 'on-desktop-obsolete-'));
  try {
    for (let version = 1; version < MANIFEST_VERSION; version++) {
      const older = randomUUID();
      await mkdir(join(root, 'files', older), { recursive: true });
      await writeFile(
        join(root, 'installed.json'),
        JSON.stringify({ version, maps: [{ invalid: 'old schema must not be interpreted' }], sources: [] }),
      );
      const store = createDesktopMapStore(root);
      expect(await store.list()).toEqual([]);
      // Starting is not committing: an older build's files stay until this one writes.
      expect(await readdir(join(root, 'files'))).toContain(older);
      const map = pack('catalogue-reinstall', 'terrain');
      await store.commit([], [map]);
      expect((await createDesktopMapStore(root).readMap('catalogue-reinstall')).record).toEqual(map.record);
      expect(await readdir(join(root, 'files'))).not.toContain(older);
    }
    const current = { version: MANIFEST_VERSION, maps: [], sources: [], unreadable: [] };
    for (const damaged of [
      { ...current, sources: undefined },
      { ...current, unreadable: undefined },
      { ...current, unreadable: ['../escape'] },
    ]) {
      await writeFile(join(root, 'installed.json'), JSON.stringify(damaged));
      await expect(createDesktopMapStore(root).list()).rejects.toThrow(/manifest/);
    }
    for (const version of [MANIFEST_VERSION + 1, String(FIRST_SOURCE_MANIFEST_VERSION), null]) {
      await writeFile(join(root, 'installed.json'), JSON.stringify({ ...current, version }));
      await expect(createDesktopMapStore(root).list()).rejects.toThrow(/manifest/);
    }
    // A newer build's files survive this build trying to install beside them.
    const newer = randomUUID();
    await mkdir(join(root, 'files', newer), { recursive: true });
    await writeFile(
      join(root, 'installed.json'),
      JSON.stringify({ ...current, version: MANIFEST_VERSION + 1 }),
    );
    await expect(createDesktopMapStore(root).commit([], [pack('later', 'terrain')])).rejects.toThrow(
      /manifest/,
    );
    expect(await readdir(join(root, 'files'))).toContain(newer);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/** A local import's record whose original files hold `size` bytes. */
const sourceRecord = (entryId: string, size: number) => ({
  kind: 'local-source',
  version: 1,
  entryId,
  name: `${entryId}.zip`,
  fingerprint: 'a'.repeat(64),
  size,
  maps: [{ folder: 'map', mapId: `${entryId}-1` }],
});

/** A generation folder holding `files` by name. */
async function generation(root: string, files: Readonly<Record<string, Uint8Array>> = {}): Promise<string> {
  const folder = randomUUID();
  await mkdir(join(root, 'files', folder), { recursive: true });
  for (const [name, bytes] of Object.entries(files))
    await writeFile(join(root, 'files', folder, name), bytes);
  return folder;
}

/** An older manifest's entry of a local import kept as one archive. */
async function archiveEntry(root: string, entryId: string, bytes: Uint8Array) {
  return {
    record: sourceRecord(entryId, bytes.length),
    folder: await generation(root, { '0.source': bytes }),
    kind: 'archive',
    paths: [''],
  };
}

/** The app's record fields of a catalogue download of entry `entryId`. */
const downloaded = (entryId: string) => ({
  source: 'original',
  entryId,
  index: { provenance: { kind: 'catalog', folder: entryId } },
});

const writeManifest = (root: string, data: unknown) =>
  writeFile(join(root, 'installed.json'), JSON.stringify(data));

/** An older build's profile: a catalogue map, a local import's converted map beside its archive, an
 *  import of a folder and, from the version that keeps them, an editor's map and a folder kept unread. */
async function olderProfile(root: string, version: number) {
  const archive = encode('archive bytes');
  const terrain = encode('terrain');
  const texts = encode('texts');
  const zip = await archiveEntry(root, 'user-zip', archive);
  const dir = {
    record: sourceRecord('user-dir', terrain.length + texts.length),
    folder: await generation(root, { '0.source': terrain, '1.source': texts }),
    kind: 'folder',
    paths: ['map/map.dat', 'map/text.cif'],
  };
  const catalogue = await generation(root, { 'cn-a.json': encode('catalogue terrain') });
  const converted = await generation(root, { 'user-zip-1.json': encode('converted terrain') });
  const authoredTerrain = encode('authored terrain');
  const editorFolder = await generation(root, { 'user-mine.json': authoredTerrain });
  const kept = await generation(root, { '0.source': encode('unread') });
  const map = (mapId: string, folder: string, record: Readonly<Record<string, unknown>>) => ({
    mapId,
    folder,
    record: { mapId, revision: randomUUID(), ...record },
    suffixes: ['.json'],
  });
  const editor = map('user-mine', editorFolder, { source: 'editor' });
  const keeps = version >= FIRST_OWN_MAPS_MANIFEST_VERSION;
  await writeManifest(root, {
    version,
    maps: [
      map('cn-a', catalogue, downloaded('cn-a')),
      map('user-zip-1', converted, { source: 'original', entryId: 'user-zip' }),
      editor,
    ],
    sources: [zip, dir],
    ...(keeps ? { unreadable: [kept] } : {}),
  });
  return {
    zip,
    dir,
    catalogue,
    converted,
    editor,
    authoredTerrain,
    kept,
    keeps,
    zipSource: { record: zip.record, input: { kind: 'archive', name: zip.record.name, bytes: archive } },
    dirSource: {
      record: dir.record,
      input: {
        kind: 'folder',
        name: dir.record.name,
        files: [
          { path: 'map/map.dat', bytes: terrain },
          { path: 'map/text.cif', bytes: texts },
        ],
      },
    },
  };
}

describe('an older manifest', () => {
  const roots: string[] = [];
  const profileRoot = async () => {
    const root = await mkdtemp(join(tmpdir(), 'on-map-store-older-'));
    roots.push(root);
    return root;
  };
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
  });

  it("keeps a player's own files through the first commit and offers the imports for a rebuild", async () => {
    // This build, and a later one reading this build's manifest as older.
    for (const reader of [MANIFEST_VERSION, MANIFEST_VERSION + 1])
      for (let version = FIRST_SOURCE_MANIFEST_VERSION; version < reader; version++) {
        const label = `version ${version} read by ${reader}`;
        const root = await profileRoot();
        const profile = await olderProfile(root, version);
        const open = () => createDesktopMapStore(root, nodeMapDisk, reader);
        const store = open();
        const authored = profile.keeps ? [profile.editor.record] : [];
        // Catalogue maps and converted imports are not read: one downloads again, the other is rebuilt.
        expect(await store.list(), label).toEqual([...authored, profile.zip.record, profile.dir.record]);
        expect(await store.unreadableCopies(), label).toBe(profile.keeps ? 1 : 0);
        const download = pack('cn-b', 'terrain');
        expect(await store.commit([], [download]), label).toBe('committed');
        const folders = await generations(root);
        const own = [profile.zip.folder, profile.dir.folder];
        if (profile.keeps) own.push(profile.editor.folder, profile.kept);
        expect(folders, label).toEqual(expect.arrayContaining(own));
        expect(folders, label).not.toContain(profile.catalogue);
        expect(folders, label).not.toContain(profile.converted);
        const restarted = open();
        expect(await restarted.list(), label).toEqual([
          ...authored,
          download.record,
          profile.zip.record,
          profile.dir.record,
        ]);
        expect(await restarted.unreadableCopies(), label).toBe(profile.keeps ? 1 : 0);
        expect(await restarted.readSource('user-zip'), label).toEqual(profile.zipSource);
        expect(await restarted.readSource('user-dir'), label).toEqual(profile.dirSource);
        if (profile.keeps)
          expect((await restarted.readMap('user-mine')).files, label).toEqual([
            ['.json', profile.authoredTerrain],
          ]);
        // The app's rebuild writes the maps and the source anew; the old copy goes once replaced.
        const rebuilt = pack('user-zip-1', 'rebuilt');
        expect(
          await restarted.commit(['user-zip-1'], [rebuilt], {
            drop: ['user-zip'],
            put: profile.zipSource,
            expected: profile.zip.record,
          }),
          label,
        ).toBe('committed');
        expect(await generations(root), label).not.toContain(profile.zip.folder);
        expect(await open().readSource('user-zip'), label).toEqual(profile.zipSource);
        expect((await open().readMap('user-zip-1')).record, label).toEqual(rebuilt.record);
      }
  });

  it("carries an editor's map and the imports into a later version, and drops the catalogue map", async () => {
    const root = await profileRoot();
    const now = createDesktopMapStore(root);
    const authored = {
      record: { mapId: 'user-mine', revision: randomUUID(), source: 'editor' },
      files: [['.json', encode('authored')]] as Files,
    };
    const catalogue = {
      record: { mapId: 'cn-a', revision: randomUUID(), ...downloaded('cn-a') },
      files: [['.json', encode('download')]] as Files,
    };
    const source = {
      record: sourceRecord('user-zip', 3),
      input: { kind: 'archive', name: 'user-zip.zip', bytes: new Uint8Array([1, 2, 3]) },
    };
    const converted = {
      record: { mapId: 'user-zip-1', revision: randomUUID(), source: 'original', entryId: 'user-zip' },
      files: [['.json', encode('converted')]] as Files,
    };
    await now.commit([], [authored]);
    await now.commit([], [catalogue]);
    await now.commit([], [converted], { drop: [], put: source });
    const later = createDesktopMapStore(root, nodeMapDisk, MANIFEST_VERSION + 1);
    expect(await later.list()).toEqual([authored.record, source.record]);
    expect(await later.commit([], [pack('cn-b', 'terrain')])).toBe('committed');
    const reopened = createDesktopMapStore(root, nodeMapDisk, MANIFEST_VERSION + 1);
    expect(byName((await reopened.readMap('user-mine')).files)).toEqual(byName(authored.files));
    expect(await reopened.readSource('user-zip')).toEqual(source);
    expect((await reopened.readMap('cn-a')).record).toBeNull();
    expect((await reopened.readMap('user-zip-1')).record).toBeNull();
    expect(await generations(root)).toHaveLength(3);
  });

  it("carries every map of the player's own into a later version and drops only what comes back", async () => {
    const root = await profileRoot();
    const now = createDesktopMapStore(root);
    const own = (mapId: string, record: Readonly<Record<string, unknown>>) => ({
      record: { mapId, revision: randomUUID(), ...record },
      files: [['.json', encode(mapId)]] as Files,
    });
    // An editor map, a map converted from a file the store no longer keeps, a record that names no
    // source, an original whose provenance does not read, and a catalogue download.
    const kept = [
      own('user-mine', { source: 'editor' }),
      own('user-lost-1', {
        source: 'original',
        entryId: 'user-lost',
        index: { provenance: { kind: 'user' } },
      }),
      own('odd', {}),
      own('cn-odd', { source: 'original', entryId: 'cn-odd', index: 'not an index' }),
    ];
    for (const map of [...kept, own('cn-a', downloaded('cn-a'))]) await now.commit([], [map]);
    const later = createDesktopMapStore(root, nodeMapDisk, MANIFEST_VERSION + 1);
    expect(await later.list()).toEqual(kept.map((map) => map.record));
    expect(await later.commit([], [pack('cn-b', 'terrain')])).toBe('committed');
    const reopened = createDesktopMapStore(root, nodeMapDisk, MANIFEST_VERSION + 1);
    for (const map of kept)
      expect(byName((await reopened.readMap(map.record.mapId)).files)).toEqual(byName(map.files));
    expect((await reopened.readMap('cn-a')).record).toBeNull();
    expect(await generations(root)).toHaveLength(kept.length + 1);
  });

  it('keeps the imported files at every failing step of the first commit', async () => {
    for (let step = 1; ; step++) {
      let calls = 0;
      for (const crash of [false, true]) {
        const label = `step ${step}${crash ? ', crash' : ''}`;
        const root = await profileRoot();
        const profile = await olderProfile(root, FIRST_SOURCE_MANIFEST_VERSION);
        const failing = failingDisk(step, crash);
        await createDesktopMapStore(root, failing.disk)
          .commit([], [pack('cn-b', 'terrain')])
          .catch(() => undefined);
        calls = failing.calls();
        const restarted = createDesktopMapStore(root);
        expect(await restarted.readSource('user-zip'), label).toEqual(profile.zipSource);
        expect(await restarted.commit([], [pack('cn-c', 'terrain')]), label).toBe('committed');
        const after = createDesktopMapStore(root);
        expect(await after.readSource('user-zip'), label).toEqual(profile.zipSource);
        expect(await after.readSource('user-dir'), label).toEqual(profile.dirSource);
      }
      if (calls < step) return;
    }
  });

  it('keeps an entry it cannot read on disk unlisted, and refuses a forged folder name', async () => {
    const root = await profileRoot();
    const intact = await archiveEntry(root, 'user-ok', encode('kept'));
    const outside = join(root, 'outside');
    await mkdir(outside);
    await writeFile(join(outside, '0.source'), encode('kept'));
    const linkedSlot = await generation(root);
    await symlink(join(outside, '0.source'), join(root, 'files', linkedSlot, '0.source'));
    const linkedFolder = randomUUID();
    await symlink(outside, join(root, 'files', linkedFolder));
    const folderEntry = async (paths: string[]) => ({
      record: sourceRecord(`user-${randomUUID()}`, paths.length),
      folder: await generation(
        root,
        Object.fromEntries(paths.map((_, i) => [`${i}.source`, new Uint8Array([i])])),
      ),
      kind: 'folder',
      paths,
    });
    const broken = [
      { ...(await archiveEntry(root, 'user-short', encode('abc'))), record: sourceRecord('user-short', 99) },
      { ...(await archiveEntry(root, 'user-gap', encode('abc'))), kind: 'folder', paths: ['a.dat', 'b.dat'] },
      { ...(await archiveEntry(root, 'cn-forged', encode('abc'))), record: sourceRecord('cn-forged', 3) },
      { ...(await archiveEntry(root, 'user-ok', encode('twin'))) },
      { record: sourceRecord('user-slot', 4), folder: linkedSlot, kind: 'archive', paths: [''] },
      { record: sourceRecord('user-link', 4), folder: linkedFolder, kind: 'archive', paths: [''] },
      await folderEntry(['../escape.dat']),
      await folderEntry(['/absolute.dat']),
      await folderEntry(['C:/drive.dat']),
    ];
    const forged = [
      'not an entry',
      null,
      { ...intact, record: sourceRecord('user-escape', 4), folder: '../outside' },
      { ...intact, record: sourceRecord('user-nested', 4), folder: `${intact.folder}/..` },
    ];
    await writeManifest(root, {
      version: FIRST_SOURCE_MANIFEST_VERSION,
      maps: [],
      sources: [...forged, intact, ...broken],
    });
    const kept = broken.map((entry) => entry.folder);
    const store = createDesktopMapStore(root);
    expect(await store.list()).toEqual([intact.record]);
    for (const entryId of ['user-short', 'user-gap', 'cn-forged', 'user-slot', 'user-link', 'user-escape'])
      expect(await store.readSource(entryId)).toBeNull();
    await store.commit([], [pack('cn-b', 'terrain')]);
    const restarted = createDesktopMapStore(root);
    expect(await restarted.list()).toEqual([expect.objectContaining({ mapId: 'cn-b' }), intact.record]);
    // The player removes the import they can see; what this build could not read stays.
    await restarted.commit([], [], { drop: ['user-ok'] });
    await createDesktopMapStore(root).commit(['cn-b'], []);
    const folders = await generations(root);
    expect(folders).toEqual(expect.arrayContaining(kept));
    expect(folders).not.toContain(intact.folder);
    expect(await readdir(outside)).toEqual(['0.source']);
    expect(await readFile(join(root, 'files', kept[0] ?? '', '0.source'))).toEqual(Buffer.from('abc'));
  });

  it('keeps every folder of a lost manifest unread and counts them for the player', async () => {
    const root = await profileRoot();
    const folders = [await generation(root, { '0.source': encode('mine') }), await generation(root)];
    const store = createDesktopMapStore(root);
    expect(await store.list()).toEqual([]);
    expect(await store.unreadableCopies()).toBe(folders.length);
    expect(await store.commit([], [pack('cn-b', 'terrain')])).toBe('committed');
    const restarted = createDesktopMapStore(root);
    expect(await restarted.unreadableCopies()).toBe(folders.length);
    await restarted.commit(['cn-b'], []);
    expect(await generations(root)).toEqual([...folders].sort());
  });

  it('fails a read it cannot finish and deletes nothing, then reads the files once it can', async () => {
    const root = await profileRoot();
    const profile = await olderProfile(root, FIRST_SOURCE_MANIFEST_VERSION);
    const locked = join(root, 'files', profile.zip.folder);
    const NO_ACCESS = 0o000;
    const OWNER_ACCESS = 0o700;
    await chmod(locked, NO_ACCESS);
    try {
      await expect(createDesktopMapStore(root).list()).rejects.toThrow(/EACCES/);
      await expect(createDesktopMapStore(root).commit([], [pack('cn-b', 'terrain')])).rejects.toThrow(
        /EACCES/,
      );
    } finally {
      await chmod(locked, OWNER_ACCESS);
    }
    expect(await generations(root)).toContain(profile.catalogue);
    expect(await createDesktopMapStore(root).readSource('user-zip')).toEqual(profile.zipSource);
  });

  it('refuses an older manifest beyond its bounds and deletes nothing', async () => {
    const root = await profileRoot();
    const entry = await archiveEntry(root, 'user-zip', encode('kept'));
    const refused = async (pattern: RegExp) => {
      await expect(createDesktopMapStore(root).list()).rejects.toThrow(pattern);
      await expect(createDesktopMapStore(root).commit([], [pack('cn-b', 'terrain')])).rejects.toThrow(
        pattern,
      );
      expect(await generations(root)).toEqual([entry.folder]);
    };
    const older = { version: FIRST_SOURCE_MANIFEST_VERSION, maps: [] };
    await writeManifest(root, {
      ...older,
      sources: Array.from({ length: MAX_OLDER_ENTRIES + 1 }, () => entry),
    });
    await refused(/manifest/);
    await writeManifest(root, { ...older, sources: { 0: entry } });
    await refused(/manifest/);
    await writeManifest(root, { ...older, sources: [entry] });
    // A sparse file: its size is refused before anything is read.
    await truncate(join(root, 'installed.json'), MAX_MANIFEST_BYTES + 1);
    await refused(/limit/);
    const elsewhere = join(root, 'elsewhere.json');
    await writeFile(elsewhere, JSON.stringify({ ...older, sources: [entry] }));
    await rm(join(root, 'installed.json'));
    await symlink(elsewhere, join(root, 'installed.json'));
    await refused(/regular file/);
  });
});
