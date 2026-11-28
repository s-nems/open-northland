import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_MAP_FILES } from '@open-northland/data/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type MapDisk, nodeMapDisk } from '../../src/maps/disk.js';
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
async function leftovers(root: string): Promise<string[]> {
  const entries: string[] = await readdir(root).catch((): string[] => []);
  const manifest = entries.includes('installed.json')
    ? (JSON.parse(await readFile(join(root, 'installed.json'), 'utf8')) as {
        maps: { folder: string }[];
        sources: { folder: string }[];
      })
    : { maps: [], sources: [] };
  const named = new Set([...manifest.maps, ...manifest.sources].map((item) => item.folder));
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
    expect(await write(old.record.revision, ['.json', '.strings.json'])).toBe('changed');
    expect(await write(old.record.revision, ['.json'], ['cn-a'])).toBe('changed');
    expect(() => write(old.record.revision, ['.json', '/../escape'])).toThrow(/suffix/);
    expect(() => write(old.record.revision, ['.json', '.script.json'])).toThrow(/Duplicate/);
    expect(() => write('not-a-revision', ['.json'])).toThrow(/kept/);
    expect(() => write(old.record.revision, [])).toThrow(/terrain/);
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
    // At the cap the batch reaches the next check, the terrain every map needs.
    expect(() => store.commit([], [map(pictures(MAX_MAP_FILES))])).toThrow(/terrain/);
    expect(() => store.commit([], [map(pictures(MAX_MAP_FILES + 1))])).toThrow(/too many files/);
    const kept = { revision: old.record.revision, suffixes: ['.json'] };
    expect(() => store.commit([], [map(pictures(MAX_MAP_FILES), kept)])).toThrow(/too many files/);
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

  it('leaves the first commit on an empty profile either absent or whole', async () => {
    const map = fullPack('cn-a', 'first');
    const state = async (store: Store) => {
      const stored = await store.readMap('cn-a');
      return { record: stored.record, files: byName(stored.files) };
    };
    await everyStep({
      seed: async () => undefined,
      commit: (store) => store.commit([], [map]),
      stored: state,
      before: { record: null, files: new Map() },
      after: { record: map.record, files: byName(map.files) },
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

it('reads an older manifest as empty and installs again, but refuses a newer or damaged one', async () => {
  const root = await mkdtemp(join(tmpdir(), 'on-desktop-obsolete-'));
  try {
    for (const version of [1, 3, 4, 5]) {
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
    await writeFile(join(root, 'installed.json'), JSON.stringify({ version: 6, maps: [] }));
    await expect(createDesktopMapStore(root).list()).rejects.toThrow(/manifest/);
    for (const version of [7, '2', null]) {
      await writeFile(join(root, 'installed.json'), JSON.stringify({ version, maps: [], sources: [] }));
      await expect(createDesktopMapStore(root).list()).rejects.toThrow(/manifest/);
    }
    // A newer build's files survive this build trying to install beside them.
    const newer = randomUUID();
    await mkdir(join(root, 'files', newer), { recursive: true });
    await writeFile(join(root, 'installed.json'), JSON.stringify({ version: 7, maps: [], sources: [] }));
    await expect(createDesktopMapStore(root).commit([], [pack('later', 'terrain')])).rejects.toThrow(
      /manifest/,
    );
    expect(await readdir(join(root, 'files'))).toContain(newer);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
