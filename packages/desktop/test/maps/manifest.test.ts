import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { nodeMapDisk } from '../../src/maps/disk.js';
import {
  FIRST_OWN_MAPS_MANIFEST_VERSION,
  FIRST_SOURCE_MANIFEST_VERSION,
  MANIFEST_VERSION,
  MAX_MANIFEST_BYTES,
  MAX_OLDER_ENTRIES,
} from '../../src/maps/manifest.js';
import { createDesktopMapStore } from '../../src/maps/store.js';
import { byName, encode, type Files, failingDisk, generations, pack } from './support.js';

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

  // A folder mode refuses nothing to root, nor to the owner on Windows.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'fails a read it cannot finish and deletes nothing, then reads the files once it can',
    async () => {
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
    },
  );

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
