import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SHOWN_REFUSALS } from '@open-northland/content/map/refusal-text';
import {
  createInstalledMapStore,
  createMapSourceRegistry,
  INSTALLED_MAP_RECORD_VERSION,
  type InstallableMap,
  type InstalledMapRecord,
  type InstalledMapStorage,
  installedRecord,
  MapStorageFullError,
  RUNNING_CONTENT,
  retainedEntries,
} from '@open-northland/content/map-source/index';
import {
  holdsEditorDocument,
  InstalledMapChangedError,
  type RecordStep,
  type SavedCheck,
  savedCheck,
} from '@open-northland/content/map-source/installed';
import {
  browserInstalledMapStorage,
  desktopInstalledMapStorage,
} from '@open-northland/content/map-source/storage';
import type { InstalledMapStore } from '@open-northland/content/map-source/store';
import { SubMapId } from '@open-northland/data';
import {
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  MAP_FORMAT_VERSION,
  type MapFileSuffix,
  SUB_MAP_DOCUMENTS,
  subMapDocumentSuffix,
} from '@open-northland/map-format';
import type { DesktopMaps } from '@open-northland/platform/desktop-bridge';
import { IDBFactory, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryInstalledStorage, TINY_FINGERPRINT } from '../../../../content/test/support/catalog-maps.js';
import { createShellMapStores } from '../../../../desktop/src/maps/combined.js';
import { type MapDisk, nodeMapDisk } from '../../../../desktop/src/maps/disk.js';
import { CONTENT_NAMES, MAP_ID, storedFiles } from '../../../../editor/test/fixtures/map.js';
import { loadMapDocuments } from '../../../../editor-ui/src/save/documents.js';

const BUDGET = 100;
/** The pack the fixture's documents say their names were checked against, which a save stamps too. */
const PACK = 'c0ffee'.padEnd(64, '0');
const PLAYS: SavedCheck = {
  pack: PACK,
  release: '0.9.0',
  build: 'build-1',
  format: MAP_FORMAT_VERSION,
  refused: [],
};

function record(mapId: string, entryId: string, installedAt: number, size: number): InstalledMapRecord {
  return {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'original',
    revision: '00000000-0000-0000-0000-000000000001',
    mapId,
    entryId,
    fingerprint: TINY_FINGERPRINT,
    irVersion: 1,
    mapFormat: MAP_FORMAT_VERSION,
    languages: ['pol'],
    index: {
      id: mapId,
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      provenance: { kind: 'catalog', folder: entryId },
    },
    installedAt,
    size,
    suffixes: ['.json'],
  };
}
/** A player's own map: one the editor saved, or one converted from a file. */
function userRecord(
  mapId: string,
  entryId: string,
  source: InstalledMapRecord['source'],
): InstalledMapRecord {
  const base = record(mapId, entryId, 1, 1);
  return {
    ...base,
    source,
    index: { ...base.index, provenance: { kind: 'user', folder: mapId } },
    ...(source === 'editor'
      ? { editor: { width: 4, height: 4, copyOf: null, binnedAt: null, check: PLAYS } }
      : {}),
  };
}
const files = (size: number) => new Map([['.json' as const, new Uint8Array(size)]]);
const install = (item: InstalledMapRecord) => ({ record: item, files: files(item.size) });

describe('installed map records', () => {
  it('reads exactly its own layout', () => {
    const good = record('cn-a', 'cn-a', 1, 1);
    expect(installedRecord(structuredClone(good))).toEqual(good);
    expect(installedRecord({ ...good, version: INSTALLED_MAP_RECORD_VERSION - 1 })).toBeNull();
    expect(installedRecord({ ...good, languages: undefined })).toBeNull();
    expect(installedRecord({ ...good, languages: ['pol', 'xx'] })).toBeNull();
    expect(installedRecord({ ...good, revision: undefined })).toBeNull();
    expect(installedRecord({ ...good, mapId: '../x' })).toBeNull();
    expect(installedRecord({ ...good, suffixes: [] })).toBeNull();
    expect(installedRecord({ ...good, mapFormat: undefined })).toBeNull();
    const withSubMap = { ...good, suffixes: ['.json', '.sub-s1.json'] };
    expect(installedRecord(structuredClone(withSubMap))).toEqual(withSubMap);
    // Any file name of the syntax every map format keeps: a later format's documents stay listed.
    const later = { ...good, suffixes: ['.meta.json', '.rules.json', '.sub-cave.rules.json'] };
    expect(installedRecord(structuredClone(later))).toEqual(later);
    expect(installedRecord({ ...good, suffixes: ['.json', '.exe'] })).toBeNull();
    expect(
      installedRecord({ ...good, index: { ...good.index, provenance: { kind: 'mod', folder: 'x' } } }),
    ).toBeNull();
    expect(installedRecord({ ...good, index: { ...good.index, id: 'other' } })).toBeNull();
    expect(installedRecord({ ...good, source: undefined })).toBeNull();
    expect(installedRecord({ ...good, source: 'generator' })).toBeNull();
    // The editor's maps are their author's own, never a catalogue download.
    expect(installedRecord({ ...good, source: 'editor' })).toBeNull();
    const authored = userRecord('mine', 'mine', 'editor');
    expect(installedRecord(structuredClone(authored))).toEqual(authored);
    const binned = {
      ...authored,
      editor: { width: 4, height: 4, copyOf: 'walhalla', binnedAt: 5, check: PLAYS },
    };
    expect(installedRecord(structuredClone(binned))).toEqual(binned);
    // The editor's facts come exactly with an editor map, well formed.
    expect(installedRecord({ ...authored, editor: undefined })).toBeNull();
    expect(installedRecord({ ...good, editor: authored.editor })).toBeNull();
    for (const facts of [
      { width: 0, height: 4, copyOf: null, binnedAt: null },
      { width: 4, height: 4, copyOf: '../x', binnedAt: null },
      { width: 4, height: 4, copyOf: null, binnedAt: -1 },
      { width: 4, height: 4, copyOf: null },
    ])
      expect(installedRecord({ ...authored, editor: facts })).toBeNull();
  });

  it("reads an editor map's check leaving out what does not read, and never refuses the map for it", () => {
    const authored = userRecord('mine', 'mine', 'editor');
    const seat = { reason: 'playable.personSeatWithoutUnit', params: { seat: 2 } };
    const stage = (name: string, refusals: unknown[], omitted = 0) => ({ stage: name, refusals, omitted });
    const read = (check: unknown) =>
      installedRecord({ ...authored, editor: { ...authored.editor, check } })?.editor?.check;
    expect(read({ ...PLAYS, refused: [stage('playable', [seat], 4)] })).toEqual({
      ...PLAYS,
      refused: [stage('playable', [seat], 4)],
    });
    // A reason this build does not know or of another stage goes, a parameter no list reads goes and
    // the reason stays, a text past the bound is cut, and a stage out of order goes.
    const unknown = { reason: 'playable.somethingNew', params: {} };
    const object = { reason: 'playable.personSeatWithoutUnit', params: { seat: { nested: 1 } } };
    const elsewhere = { reason: 'fit.offMap', params: { hx: 1, hy: 2 } };
    const long = { reason: 'contentNames.missing', params: { kind: 'tribe', name: 'x'.repeat(5000) } };
    expect(
      read({
        pack: 'not a digest',
        release: 7,
        build: 'b'.repeat(500),
        refused: [
          stage('contentNames', [long]),
          stage('playable', [unknown, seat, object, elsewhere], 1),
          stage('references', [{ reason: 'references.emptyField', params: {} }]),
        ],
      }),
    ).toEqual({
      pack: null,
      release: '',
      build: null,
      format: null,
      refused: [
        stage('contentNames', [{ ...long, params: { kind: 'tribe', name: 'x'.repeat(1024) } }]),
        stage('playable', [seat, { ...object, params: {} }], 2),
      ],
    });
    for (const broken of [
      null,
      undefined,
      'check',
      { refused: 'many' },
      { refused: [stage('nowhere', [seat])] },
    ])
      expect(read(broken)).toEqual({ pack: null, release: '', build: null, format: null, refused: [] });
  });
});

describe("the check an editor map's save keeps", () => {
  const stamp = { pack: PACK, release: '0.9.0', build: 'build-1' };
  /** The fixture with its main script's units replaced. */
  const withUnits = (units: readonly Record<string, unknown>[]) => {
    const files = storedFiles();
    const script = JSON.parse(files.documents.script ?? '{}') as Record<string, unknown>;
    return { ...files, documents: { ...files.documents, script: JSON.stringify({ ...script, units }) } };
  };

  it('finds nothing in a map the game plays', () => {
    expect(savedCheck(storedFiles(), CONTENT_NAMES, stamp)).toEqual({
      ...stamp,
      format: MAP_FORMAT_VERSION,
      refused: [],
    });
  });

  it('keeps every refusing stage in order, each cut to its first reasons and counted', () => {
    const units = Array.from({ length: 5 }, (_, at) => ({
      id: `u${at + 1}`,
      kind: 'person',
      hx: 1,
      hy: 1,
      seat: 1,
      tribe: `troll${at}`,
      profession: 'civilian',
    }));
    const check = savedCheck(withUnits(units), CONTENT_NAMES, stamp);
    expect(check.refused.map(({ stage, refusals, omitted }) => [stage, refusals.length, omitted])).toEqual([
      ['contentNames', SHOWN_REFUSALS, 5 - SHOWN_REFUSALS],
      ['playable', 1, 0],
    ]);
    expect(check.refused[0]?.refusals[0]).toEqual({
      reason: 'contentNames.missing',
      params: { kind: 'tribe', name: 'troll0', pack: PACK },
    });
    // What a record keeps reads back whole.
    const mine = userRecord('mine', 'mine', 'editor');
    const authored = { ...mine, editor: { width: 4, height: 4, copyOf: null, binnedAt: null, check } };
    expect(installedRecord(structuredClone(authored))?.editor?.check).toEqual(check);
  });

  it("keeps the one stage of documents that do not read, without the parser's own words", () => {
    const files = storedFiles();
    const cut = { ...files, documents: { ...files.documents, terrain: '{"width": 1e9' } };
    const [parse] = savedCheck(cut, CONTENT_NAMES, stamp).refused;
    expect(parse?.stage).toBe('parse');
    expect(parse?.refusals[0]).toEqual({ reason: 'parse.invalidJson', params: {} });
  });
});

describe('the web budget', () => {
  it('keeps whole entries, newest first, and always the incoming one', () => {
    const stored = [
      record('old', 'old', 1, 40),
      record('mid-1', 'mid', 2, 20),
      record('mid-2', 'mid', 2, 20),
      record('new', 'new', 3, 30),
    ];
    expect([...retainedEntries(stored, [record('in', 'in', 4, 30)], BUDGET)].sort()).toEqual([
      'in',
      'mid',
      'new',
    ]);
    expect(() => retainedEntries(stored, [record('huge', 'huge', 4, BUDGET + 1)], BUDGET)).toThrow(
      MapStorageFullError,
    );
    expect(() => retainedEntries([], [record('a', 'a', 1, 1), record('b', 'b', 1, 1)], BUDGET)).toThrow(
      /one/,
    );
  });
});

describe('an installed map store', () => {
  it('replaces an entry, evicts the least recently installed and removes on request', async () => {
    const { storage, records, files: stored } = memoryInstalledStorage();
    const store = createInstalledMapStore(storage, { budget: BUDGET });
    await store.install('first', [install(record('first', 'first', 1, 50))]);
    await store.install('pack', [
      install(record('pack', 'pack', 2, 30)),
      install(record('pack-2', 'pack', 2, 10)),
    ]);
    await store.install('pack', [install(record('pack', 'pack', 3, 30))]);
    expect([...records.keys()].sort()).toEqual(['first', 'pack']);
    await store.install('big', [install(record('big', 'big', 4, 60))]);
    expect([...records.keys()].sort()).toEqual(['big', 'pack']);
    expect([...stored.keys()].sort()).toEqual(['big.json', 'pack.json']);
    await store.remove('pack');
    expect((await store.list()).map((item) => item.mapId)).toEqual(['big']);
    await expect(store.install('x', [install(record('y', 'y', 5, 1))])).rejects.toThrow(/one entry/);
  });

  it('stores an editor map without a retained source, and a converted local map only with one', async () => {
    const { storage, records } = memoryInstalledStorage();
    const store = createInstalledMapStore(storage, { budget: BUDGET });
    await store.install('mine', [install(userRecord('mine', 'mine', 'editor'))]);
    expect([...records.keys()]).toEqual(['mine']);
    expect(await store.sources()).toEqual([]);

    await expect(
      store.install('user-a', [install(userRecord('user-a-1', 'user-a', 'original'))]),
    ).rejects.toThrow(/require their source/);
    await expect(
      store.install('mixed', [
        install(userRecord('mixed-1', 'mixed', 'editor')),
        install(userRecord('mixed-2', 'mixed', 'original')),
      ]),
    ).rejects.toThrow(/require their source/);
    // The editor's maps count against no budget: a download fills it alone and evicts none of them.
    await store.install('big', [install(record('big', 'big', 2, BUDGET))]);
    await store.install('huge', [install({ ...userRecord('huge', 'huge', 'editor'), size: BUDGET * 2 })]);
    expect([...records.keys()].sort()).toEqual(['big', 'huge', 'mine']);
    await store.install('next', [install(record('next', 'next', 3, BUDGET))]);
    expect([...records.keys()].sort()).toEqual(['huge', 'mine', 'next']);
  });

  it('stores a new map only while it holds no record of its id, readable or not, and writes nothing else', async () => {
    const { storage, records } = memoryInstalledStorage();
    const store = createInstalledMapStore(storage, { budget: null });
    const mine = userRecord('mine', 'mine', 'editor');
    await store.installNew('mine', [install(mine)]);
    const again = { ...mine, revision: '00000000-0000-0000-0000-000000000009' };
    await expect(store.installNew('mine', [install(again)])).rejects.toBeInstanceOf(InstalledMapChangedError);
    expect(records.get('mine')).toEqual(mine);
    records.set('newer', {
      ...userRecord('newer', 'newer', 'editor'),
      version: INSTALLED_MAP_RECORD_VERSION + 1,
    });
    await expect(
      store.installNew('newer', [install(userRecord('newer', 'newer', 'editor'))]),
    ).rejects.toBeInstanceOf(InstalledMapChangedError);
    expect((records.get('newer') as { version: number }).version).toBe(INSTALLED_MAP_RECORD_VERSION + 1);
  });

  it('removes a map at a revision only while the map is at it', async () => {
    const { storage, records } = memoryInstalledStorage();
    const store = createInstalledMapStore(storage, { budget: null });
    const mine = userRecord('mine', 'mine', 'editor');
    await store.install('mine', [install(mine)]);
    await expect(store.remove('mine', '00000000-0000-0000-0000-000000000009')).rejects.toBeInstanceOf(
      InstalledMapChangedError,
    );
    expect([...records.keys()]).toEqual(['mine']);
    await store.remove('mine', mine.revision);
    expect([...records.keys()]).toEqual([]);
    await expect(store.remove('mine', mine.revision)).rejects.toBeInstanceOf(InstalledMapChangedError);
  });

  it('lists what it cannot read with why, without dropping anything for the listing', async () => {
    const { storage, records } = memoryInstalledStorage();
    const mine = userRecord('mine', 'mine', 'editor');
    records.set('mine', mine);
    records.set('older', {
      ...userRecord('older', 'older', 'editor'),
      version: INSTALLED_MAP_RECORD_VERSION - 1,
    });
    records.set('newer', {
      ...userRecord('newer', 'newer', 'editor'),
      version: INSTALLED_MAP_RECORD_VERSION + 1,
    });
    records.set('broken', { version: INSTALLED_MAP_RECORD_VERSION, mapId: 'broken', source: 'editor' });
    records.set('nameless', 'not a record');
    const store = createInstalledMapStore(storage, { budget: null });
    const { maps, unreadable, missing } = await store.inventory();
    expect(maps).toEqual([mine]);
    expect(unreadable.map(({ mapId, why }) => [mapId, why]).sort()).toEqual([
      ['broken', 'broken'],
      ['newer', 'newer'],
      ['older', 'older'],
    ]);
    // The memory storage cannot tell a lost file without reading it.
    expect(missing).toBeNull();
    expect(records.size).toBe(5);
  });

  it("drops an unread download's record with its files on the next install and keeps every other", async () => {
    const { storage, records, files: stored } = memoryInstalledStorage();
    records.set('cn-old', { ...record('cn-old', 'cn-old', 1, 1), version: OLDER });
    records.set('broken', { version: 0, mapId: 'broken' });
    // Converted from a player's file the store no longer keeps: nothing would bring it back. Nor does
    // anything show a converted map whose provenance does not read comes back.
    records.set('user-lost-1', { ...userRecord('user-lost-1', 'user-lost', 'original'), version: OLDER });
    records.set('no-index', { ...record('no-index', 'no-index', 1, 1), version: OLDER, index: 'gone' });
    records.set('no-kind', {
      ...record('no-kind', 'no-kind', 1, 1),
      version: OLDER,
      index: { id: 'no-kind', provenance: null },
    });
    const kept = ['broken', 'no-index', 'no-kind', 'user-lost-1'];
    for (const mapId of ['cn-old', ...kept]) stored.set(`${mapId}.json`, new Uint8Array(1));
    const store = createInstalledMapStore(storage, { budget: null });
    expect(await store.list()).toEqual([]);
    await store.install('a', [install(record('a', 'a', 1, 1))]);
    expect([...records.keys()].sort()).toEqual(['a', ...kept]);
    expect([...stored.keys()].sort()).toEqual(['a', ...kept].map((mapId) => `${mapId}.json`));
  });

  it('keeps terrain and sidecars on one revision after a replacement', async () => {
    const { storage } = memoryInstalledStorage();
    const store = createInstalledMapStore(storage, { budget: null });
    const first = { ...record('a', 'a', 1, 2), suffixes: ['.json', '.script.json'] as const };
    const pack = (item: InstalledMapRecord, text: string) => ({
      record: item,
      files: new Map(item.suffixes.map((suffix) => [suffix, new TextEncoder().encode(text)])),
    });
    await store.install('a', [pack(first, 'old')]);
    const files = store.fetchFor(first);
    expect(await (await files('/maps/a.json')).text()).toBe('old');
    await store.install('a', [pack({ ...first, installedAt: 2 }, 'new')]);
    expect(await (await files('/maps/a.script.json')).text()).toBe('old');
  });

  it('rejects a stale handle before its first read without eagerly loading files', async () => {
    const { storage } = memoryInstalledStorage();
    let reads = 0;
    const store = createInstalledMapStore(
      {
        ...storage,
        readMap: async (id) => {
          reads++;
          return storage.readMap(id);
        },
      },
      { budget: null },
    );
    const first = record('a', 'a', 1, 1);
    await store.install('a', [install(first)]);
    const files = store.fetchFor(first);
    await store.list();
    expect(reads).toBe(0);
    await store.install('a', [install({ ...first, revision: '00000000-0000-0000-0000-000000000002' })]);
    await expect(files('/maps/a.json')).rejects.toBeInstanceOf(InstalledMapChangedError);
    expect(reads).toBe(1);
  });

  it('reads installed bytes through the source fetch', async () => {
    const { storage } = memoryInstalledStorage();
    const kept = createInstalledMapStore(storage, { budget: null });
    await kept.install('a', [
      { record: record('a', 'a', 1, 2), files: new Map([['.json', new Uint8Array([123, 125])]]) },
    ]);
    expect(await (await kept.fetchFor(record('a', 'a', 1, 2))('/maps/a.json')).json()).toEqual({});
  });
});

/** A revision id numbered `n`. */
const revision = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

/** The layout before this build's, which a test's own step lifts: it held no `languages`. */
const OLDER = INSTALLED_MAP_RECORD_VERSION - 1;
const OLDER_STEPS: readonly RecordStep[] = [
  {
    from: OLDER,
    lift: (raw) => {
      if (raw.mapId === 'boom') throw new Error('a step meets what it does not expect');
      return { ...raw, languages: ['pol'] };
    },
  },
];
/** `stored` as the older layout wrote it. */
const inOlderLayout = (stored: InstalledMapRecord): Record<string, unknown> => ({
  ...Object.fromEntries(Object.entries(stored).filter(([key]) => key !== 'languages')),
  version: OLDER,
});

/** The editor fixture's map, a main map and a sub-map, under an editor record of this layout. */
function authoredMap(): InstallableMap {
  const stored = storedFiles();
  const files = new Map<MapFileSuffix, Uint8Array>();
  for (const kind of MAP_DOCUMENTS)
    files.set(MAP_DOCUMENT_SUFFIXES[kind], text(stored.documents[kind] ?? ''));
  for (const [id, documents] of stored.subMaps)
    for (const kind of SUB_MAP_DOCUMENTS)
      files.set(subMapDocumentSuffix(SubMapId.parse(id), kind), text(documents[kind] ?? ''));
  const base = userRecord(MAP_ID, MAP_ID, 'editor');
  const size = [...files.values()].reduce((sum, bytes) => sum + bytes.length, 0);
  return { record: { ...base, revision: revision(1), size, suffixes: [...files.keys()] }, files };
}

/**
 * An editor map stored under the older layout, read first by this build, whose steps lift no older
 * layout, then by one that lifts it: the first keeps it with its files and writes over it nowhere; the
 * second opens, plays and saves it as a map of its own layout. Neither drops it on another write; a
 * record kept unread leaves only when the player removes it.
 */
async function authoredAcrossALayoutChange(storage: InstalledMapStorage): Promise<void> {
  const authored = authoredMap();
  const older = inOlderLayout(authored.record);
  await storage.commit([], [{ record: older as never, files: authored.files }], { drop: [] });
  const download = (mapId: string) => install(record(mapId, mapId, 1, 1));

  const unlifted = createInstalledMapStore(storage, { budget: null });
  const { maps, unreadable } = await unlifted.inventory();
  expect(maps).toEqual([]);
  expect(unreadable.map(({ mapId, why, reproducible }) => ({ mapId, why, reproducible }))).toEqual([
    { mapId: MAP_ID, why: 'older', reproducible: false },
  ]);
  await unlifted.install('cn-x', [download('cn-x')]);
  await expect(unlifted.install(MAP_ID, [authored])).rejects.toBeInstanceOf(InstalledMapChangedError);
  expect(await storage.readMap(MAP_ID)).toEqual({ record: older, files: authored.files });
  expect(texts((await unlifted.keptFiles(MAP_ID)) ?? new Map())).toEqual(texts(authored.files));
  expect(await unlifted.keptFiles('cn-x')).toBeNull();

  const store = createInstalledMapStore(storage, { budget: null, steps: OLDER_STEPS });
  const lifted = (await store.list()).find((item) => item.mapId === MAP_ID);
  expect(lifted).toEqual({ ...authored.record, languages: ['pol'] });
  if (lifted === undefined) throw new Error('the older record does not lift');
  const opened = await loadMapDocuments(
    MAP_ID,
    CONTENT_NAMES,
    store.fetchFor(lifted),
    holdsEditorDocument(lifted),
  );
  expect(opened.map?.subMaps.size).toBe(1);
  const registry = createMapSourceRegistry({
    shipped: async () => [],
    store: () => store,
    running: RUNNING_CONTENT,
  });
  expect(await registry.find(MAP_ID)).toMatchObject({ editor: true, stale: false });
  expect((await registry.find(MAP_ID))?.refused).toBeUndefined();
  await store.install('cn-y', [download('cn-y')]);
  // The author's next save writes the record of this layout over the older one, at its revision.
  const saved = { ...lifted, revision: revision(2) };
  await store.update(
    saved,
    new Map([['.script.json', authored.files.get('.script.json') ?? text('')]]),
    lifted.revision,
  );
  const after = await storage.readMap(MAP_ID);
  expect(installedRecord(after.record)).toEqual(saved);
  expect(texts(after.files)).toEqual(texts(authored.files));
  expect((await store.list()).map((item) => item.mapId).sort()).toEqual([MAP_ID, 'cn-x', 'cn-y'].sort());

  // The player removes a record kept unread for good: it goes with its files, and nothing else does.
  const second = inOlderLayout({ ...userRecord('kept-2', 'kept-2', 'editor'), revision: revision(3) });
  await storage.commit([], [{ record: second as never, files: new Map([['.meta.json', text('kept')]]) }], {
    drop: [],
  });
  await expect(unlifted.removeKept('cn-x')).rejects.toBeInstanceOf(InstalledMapChangedError);
  await unlifted.removeKept('kept-2');
  expect((await storage.readMap('kept-2')).files.size).toBe(0);
  expect((await unlifted.inventory()).unreadable).toEqual([]);
  expect((await store.list()).map((item) => item.mapId).sort()).toEqual([MAP_ID, 'cn-x', 'cn-y'].sort());
  expect(texts((await storage.readMap(MAP_ID)).files)).toEqual(texts(authored.files));
}

describe('a record layout change', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps an author's map of an older layout in the browser, and plays it once a step lifts it", async () => {
    await authoredAcrossALayoutChange(browserInstalledMapStorage());
  });

  it('reads forged and half-written older records without throwing, dropping one or losing another map', async () => {
    const { storage, records, files: stored } = memoryInstalledStorage();
    const mine = userRecord('mine', 'mine', 'editor');
    const older = (mapId: string, extra: Record<string, unknown> = {}) => ({
      ...inOlderLayout(userRecord(mapId, mapId, 'editor')),
      ...extra,
    });
    const catalogue = (mapId: string) => ({
      id: mapId,
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      provenance: { kind: 'catalog', folder: mapId },
    });
    records.set('mine', mine);
    // Under other keys: an older editor record and a download's record, both naming `mine`.
    records.set('twin', older('mine'));
    records.set('evil', { ...record('mine', 'mine', 1, 1), version: OLDER });
    // The editor's own source with a catalogue id, wrong types, a row no schema reads, a step that
    // throws, an id no store takes, and an editor map whose script the store lacks.
    records.set('cn-claim', older('cn-claim', { index: catalogue('cn-claim') }));
    records.set('types', {
      version: OLDER,
      source: 'editor',
      mapId: 'types',
      revision: 7,
      suffixes: '.json',
      editor: [],
    });
    records.set('huge', older('huge', { index: { id: 'huge', name: { pol: 'x'.repeat(10_000_000) } } }));
    records.set('boom', older('boom'));
    records.set('long', { ...older('mine'), mapId: 'x'.repeat(1_000_000) });
    records.set('lacking', older('lacking', { suffixes: ['.json', '.script.json'] }));
    for (const mapId of ['mine', 'cn-claim', 'types', 'huge', 'boom', 'lacking'])
      stored.set(`${mapId}.json`, text(mapId));
    const store = createInstalledMapStore(storage, { budget: null, steps: OLDER_STEPS });

    const { maps, unreadable } = await store.inventory();
    expect(maps.map((item) => item.mapId).sort()).toEqual(['huge', 'lacking', 'mine']);
    expect(maps.find((item) => item.mapId === 'mine')).toEqual(mine);
    // A row that does not read is no reason to hide the map: it lists by its id.
    expect(maps.find((item) => item.mapId === 'huge')?.index).toEqual({
      id: 'huge',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      provenance: { kind: 'user', folder: 'huge' },
    });
    expect(
      unreadable.map(({ mapId, why, reproducible }) => `${mapId} ${why} ${reproducible}`).sort(),
    ).toEqual(['boom older false', 'cn-claim older false', 'types older false']);
    const lacking = maps.find((item) => item.mapId === 'lacking');
    if (lacking === undefined) throw new Error('the lacking map does not list');
    expect((await store.fetchFor(lacking)('/maps/lacking.script.json')).status).toBe(404);

    await store.install('cn-new', [install(record('cn-new', 'cn-new', 1, 1))]);
    await expect(
      store.install('cn-claim', [install(record('cn-claim', 'cn-claim', 1, 1))]),
    ).rejects.toBeInstanceOf(InstalledMapChangedError);
    expect([...records.keys()].sort()).toEqual(
      ['boom', 'cn-claim', 'cn-new', 'evil', 'huge', 'lacking', 'long', 'mine', 'twin', 'types'].sort(),
    );
    expect(records.get('mine')).toEqual(mine);
    expect(records.get('cn-claim')).toEqual(older('cn-claim', { index: catalogue('cn-claim') }));
    expect(stored.get('mine.json')).toEqual(text('mine'));
    // The author saves over the map another record names, which takes nothing of it.
    await store.remove('mine', mine.revision);
    expect(records.has('mine')).toBe(false);
    expect(stored.has('cn-claim.json')).toBe(true);
  });
});
const PICTURE = '.asset-0123456789abcdef.png' as const;
const RECORDING = '.asset-fedcba9876543210.ogg' as const;
const SUB_MAP = '.sub-s1.json' as const;
const text = (value: string) => new TextEncoder().encode(value);
/** A stored map's files as text, by suffix. */
const texts = (stored: ReadonlyMap<string, Uint8Array>) =>
  new Map([...stored].map(([suffix, bytes]) => [suffix, new TextDecoder().decode(bytes)]));

/** Map `a` with a terrain, a script, a picture and one sub-map's terrain, each holding its suffix. */
function storedMap(n: number): { record: InstalledMapRecord; files: Map<MapFileSuffix, Uint8Array> } {
  const suffixes: MapFileSuffix[] = ['.json', '.script.json', PICTURE, SUB_MAP];
  return {
    record: { ...record('a', 'a', n, 4), revision: revision(n), suffixes },
    files: new Map(suffixes.map((suffix) => [suffix, text(suffix)])),
  };
}

describe("an installed map's fetch", () => {
  it('reads the documents once without the assets, and an asset only when it is fetched', async () => {
    const { storage } = memoryInstalledStorage();
    const parts: (string | undefined)[] = [];
    const assets: string[] = [];
    const store = createInstalledMapStore(
      {
        ...storage,
        readMap: async (id, part) => {
          parts.push(part);
          return storage.readMap(id, part);
        },
        readFile: async (id, suffix) => {
          assets.push(suffix);
          return storage.readFile(id, suffix);
        },
      },
      { budget: null },
    );
    const first = storedMap(1);
    await store.install('a', [first]);
    const files = store.fetchFor(first.record);
    expect(await (await files('/maps/a.script.json')).text()).toBe('.script.json');
    expect(await (await files(`/maps/a${SUB_MAP}`)).text()).toBe(SUB_MAP);
    expect(parts).toEqual(['documents']);
    expect(assets).toEqual([]);
    expect(await (await files(`/maps/a${PICTURE}`)).text()).toBe(PICTURE);
    expect((await files(`/maps/a${RECORDING}`)).status).toBe(404);
    expect(assets).toEqual([PICTURE]);
  });
});

describe('a one-document update over the web storage', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** The script rewritten, a recording added and the sub-map gone, at revision 2. */
  const next = (): InstalledMapRecord => ({
    ...record('a', 'a', 2, 4),
    revision: revision(2),
    suffixes: ['.json', '.script.json', PICTURE, RECORDING],
  });
  const written = new Map<MapFileSuffix, Uint8Array>([
    ['.script.json', text('new script')],
    [RECORDING, text('recording')],
  ]);
  const mapIds = async (store: InstalledMapStore) => (await store.list()).map((item) => item.mapId).sort();

  it('reads the documents of one revision without the assets', async () => {
    const storage = browserInstalledMapStorage();
    await createInstalledMapStore(storage, { budget: null }).install('a', [storedMap(1)]);
    const stored = await storage.readMap('a', 'documents');
    expect(stored.record).toEqual(storedMap(1).record);
    expect(texts(stored.files)).toEqual(
      new Map([
        ['.json', '.json'],
        ['.script.json', '.script.json'],
        [SUB_MAP, SUB_MAP],
      ]),
    );
  });

  it('tells the files a map lacks from the keys alone', async () => {
    const storage = browserInstalledMapStorage();
    const store = createInstalledMapStore(storage, { budget: null });
    await store.install('a', [storedMap(1)]);
    expect((await store.inventory()).missing).toEqual(new Map());
    const opening = indexedDB.open('open-northland-installed-maps');
    await new Promise((resolve) => {
      opening.onsuccess = resolve;
    });
    const db = opening.result;
    const txn = db.transaction('files', 'readwrite');
    txn.objectStore('files').delete(`a${SUB_MAP}`);
    await new Promise((resolve) => {
      txn.oncomplete = resolve;
    });
    db.close();
    expect((await store.inventory()).missing).toEqual(new Map([['a', [SUB_MAP]]]));
  });

  it('writes the files it names, drops the ones its record leaves out and keeps the others byte-equal', async () => {
    const storage = browserInstalledMapStorage();
    const store = createInstalledMapStore(storage, { budget: null });
    await store.install('a', [storedMap(1)]);
    await store.update(next(), written, revision(1));
    const stored = await storage.readMap('a');
    expect(stored.record).toEqual(next());
    expect(texts(stored.files)).toEqual(
      new Map([
        ['.json', '.json'],
        ['.script.json', 'new script'],
        [PICTURE, PICTURE],
        [RECORDING, 'recording'],
      ]),
    );
  });

  it('never drops a record a newer build wrote, on an install, an update or a removal', async () => {
    const storage = browserInstalledMapStorage();
    const newer = { ...userRecord('newer', 'newer', 'editor'), version: INSTALLED_MAP_RECORD_VERSION + 1 };
    const dropped: string[] = [];
    const store = createInstalledMapStore(
      {
        ...storage,
        records: async () => [...(await storage.records()), newer],
        commit: (drop, put, sources) => {
          dropped.push(...drop);
          return storage.commit(drop, put, sources);
        },
      },
      { budget: BUDGET },
    );
    await store.install('a', [storedMap(1)]);
    await store.update(next(), written, revision(1));
    await store.remove('a');
    expect(await mapIds(store)).toEqual([]);
    expect(dropped).toEqual(['a']);
  });

  it('refuses a write against a revision the map has left, a file it lacks or a stored asset, and keeps the map whole', async () => {
    const storage = browserInstalledMapStorage();
    const store = createInstalledMapStore(storage, { budget: null });
    const first = storedMap(1);
    await store.install('a', [first]);
    await expect(store.update(next(), written, revision(3))).rejects.toBeInstanceOf(InstalledMapChangedError);
    // The storage's own check, which a write that bypassed the store meets inside its transaction.
    await expect(
      storage.commit(
        [],
        [{ record: next(), files: written, keep: { revision: revision(3), suffixes: ['.json'] } }],
        {
          drop: [],
        },
      ),
    ).rejects.toBeInstanceOf(InstalledMapChangedError);
    await expect(
      store.update({ ...next(), suffixes: [...next().suffixes, '.texts.json'] }, written, revision(1)),
    ).rejects.toThrow(/keeps only/);
    await expect(
      store.update(next(), new Map([...written, [PICTURE, text('again')]]), revision(1)),
    ).rejects.toThrow(/asset/);
    await expect(store.update({ ...next(), revision: revision(1) }, written, revision(1))).rejects.toThrow(
      /new record/,
    );
    await expect(
      store.update({ ...next(), suffixes: ['.json', '.script.json'] }, written, revision(1)),
    ).rejects.toThrow(/new record/);
    await expect(
      store.update(
        { ...next(), mapFormat: MAP_FORMAT_VERSION + 1 },
        new Map([[RECORDING, text('recording')]]),
        revision(1),
      ),
    ).rejects.toThrow(/every document/);
    const stored = await storage.readMap('a');
    expect(stored.record).toEqual(first.record);
    expect(texts(stored.files)).toEqual(texts(first.files));
  });

  it('counts its new size in the web budget, evicting an older download before refusing', async () => {
    const store = createInstalledMapStore(browserInstalledMapStorage(), { budget: BUDGET });
    await store.install('old', [install(record('old', 'old', 1, 30))]);
    const first = { ...storedMap(2), record: { ...storedMap(2).record, size: 30 } };
    await store.install('a', [first]);
    const grown = (size: number, n: number): InstalledMapRecord => ({
      ...next(),
      size,
      revision: revision(n),
    });
    await store.update(grown(BUDGET - 30, 3), written, first.record.revision);
    expect(await mapIds(store)).toEqual(['a', 'old']);
    const script = new Map([['.script.json' as const, text('later script')]]);
    await store.update(grown(BUDGET, 4), script, revision(3));
    expect(await mapIds(store)).toEqual(['a']);
    await expect(store.update(grown(BUDGET + 1, 5), script, revision(4))).rejects.toBeInstanceOf(
      MapStorageFullError,
    );
    expect((await store.list())[0]?.revision).toBe(revision(4));
  });

  it('keeps the map and the download it would evict when the browser refuses the write', async () => {
    const storage = browserInstalledMapStorage();
    const store = createInstalledMapStore(storage, { budget: BUDGET });
    await store.install('old', [install(record('old', 'old', 1, 30))]);
    const first = { ...storedMap(2), record: { ...storedMap(2).record, size: 30 } };
    await store.install('a', [first]);
    // The record's put, the write's last request, is refused for want of room.
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (key === 'a') throw new DOMException('', 'QuotaExceededError');
      return put.call(this, value, key);
    });
    await expect(
      store.update({ ...next(), size: BUDGET, revision: revision(3) }, written, first.record.revision),
    ).rejects.toBeInstanceOf(MapStorageFullError);
    vi.restoreAllMocks();
    expect(await mapIds(store)).toEqual(['a', 'old']);
    const stored = await storage.readMap('a');
    expect(stored.record).toEqual(first.record);
    expect(texts(stored.files)).toEqual(texts(first.files));
  });
});

describe('an installed map store over the desktop shell', () => {
  /** The page's bridge to a shell store rooted in `root`, writing through `disk`. */
  const bridge = (root: string, disk: MapDisk = nodeMapDisk): DesktopMaps => {
    const { maps, versions } = createShellMapStores(root, (path) => rm(path, { recursive: true }), disk);
    return {
      ...maps,
      ...versions,
      pick: async () => ({ kind: 'cancelled' }),
      drop: async () => ({ kind: 'cancelled' }),
      cancelPick: async () => {},
      saveFile: async () => ({ kind: 'cancelled' }),
      showUnreadableCopies: async () => {},
      showFolder: async () => {},
      scanFolder: async () => ({ zips: [], problems: [] }),
      unpack: async () => 'changed',
      closed: async () => {},
    };
  };
  const fullDisk: MapDisk = {
    ...nodeMapDisk,
    create: async () => {
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    },
  };

  it("keeps an author's map of an older layout on disk, and plays it once a step lifts it", async () => {
    const root = await mkdtemp(join(tmpdir(), 'on-app-desktop-layout-'));
    try {
      await authoredAcrossALayoutChange(desktopInstalledMapStorage(bridge(root)));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("lists an author's map again from its folder once the shell's cache is gone", async () => {
    const root = await mkdtemp(join(tmpdir(), 'on-app-desktop-cache-'));
    try {
      const authored = authoredMap();
      const { editor } = authored.record;
      if (editor === undefined) throw new Error('the fixture is no author map');
      await createInstalledMapStore(desktopInstalledMapStorage(bridge(root)), { budget: null }).install(
        MAP_ID,
        [authored],
      );
      await rm(join(root, 'maps-folder.json'));
      const { fingerprint, irVersion, languages, index } = authored.record;
      const relist = {
        running: { build: editor.check.build, irVersion },
        rebuilt: async () => ({ fingerprint, irVersion, languages, index, check: editor.check }),
      };
      const store = createInstalledMapStore(desktopInstalledMapStorage(bridge(root)), {
        budget: null,
        relist,
      });
      // The record made from the folder lists at once, the caches of its documents made behind it,
      // which a shown list waits for once.
      expect(await store.list()).toMatchObject([{ mapId: MAP_ID, source: 'editor' }]);
      expect(await store.relisted()).toBe(true);
      expect(await store.list()).toMatchObject([{ mapId: MAP_ID, source: 'editor', fingerprint, index }]);
      expect(await store.relisted()).toBe(false);
      const [listed] = await store.list();
      const opened = await loadMapDocuments(
        MAP_ID,
        CONTENT_NAMES,
        store.fetchFor(listed as InstalledMapRecord),
        true,
      );
      expect(opened.map?.subMaps.size).toBe(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('writes one document through the shell, and answers a full disk and a moved map as the web store does', async () => {
    const root = await mkdtemp(join(tmpdir(), 'on-app-desktop-full-'));
    try {
      const storage = desktopInstalledMapStorage(bridge(root));
      const store = createInstalledMapStore(storage, { budget: null });
      const first = storedMap(1);
      await store.install('a', [first]);
      const second: InstalledMapRecord = { ...first.record, revision: revision(2) };
      await store.update(second, new Map([['.script.json', text('new script')]]), revision(1));
      const full = createInstalledMapStore(desktopInstalledMapStorage(bridge(root, fullDisk)), {
        budget: null,
      });
      await expect(
        full.update(
          { ...second, revision: revision(3) },
          new Map([['.script.json', text('lost')]]),
          revision(2),
        ),
      ).rejects.toBeInstanceOf(MapStorageFullError);
      // The shell's own guard, as a write that bypassed the page's store would meet it.
      await expect(
        storage.commit(
          [],
          [
            {
              record: { ...second, revision: revision(4) },
              files: new Map([['.script.json', text('stale')]]),
              keep: { revision: revision(1), suffixes: ['.json', PICTURE, SUB_MAP] },
            },
          ],
          { drop: [] },
        ),
      ).rejects.toBeInstanceOf(InstalledMapChangedError);
      const stored = await desktopInstalledMapStorage(bridge(root)).readMap('a');
      expect(stored.record).toEqual(second);
      expect(texts(stored.files)).toEqual(new Map([...texts(first.files), ['.script.json', 'new script']]));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
