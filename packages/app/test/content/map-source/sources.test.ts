import { readMapFiles } from '@open-northland/content/map/documents';
import { loadTerrainMap } from '@open-northland/content/map/loader';
import {
  createInstalledMapStore,
  createMapSourceRegistry,
  INSTALLED_MAP_RECORD_VERSION,
  type InstalledMapRecord,
  type InstalledMapStore,
  mergeMapSources,
  storedMapFetch,
} from '@open-northland/content/map-source/index';
import { type CheckedStage, InstalledMapChangedError } from '@open-northland/content/map-source/installed';
import type { RunningContent } from '@open-northland/content/map-source/sources';
import type { MapsIndexEntry } from '@open-northland/data';
import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  MENU_PICTURE,
  memoryInstalledStorage,
  TINY_FINGERPRINT,
  TINY_MAP,
} from '../../../../content/test/support/catalog-maps.js';
import { PNG } from '../../../../content/test/support/map-envelope.js';
import { vp8l, webpFile } from '../../../../map-format/test/support/webp.js';
import { subMissionPool } from '../../../src/entries/map/sub-missions.js';

const IR = 9;
const shipped: MapsIndexEntry[] = [
  {
    id: 'wyspa',
    fingerprint: TINY_FINGERPRINT,
    picture: MENU_PICTURE,
    minimap: true,
    provenance: { kind: 'mod', folder: 'maps/wyspa' },
  },
  { id: 'cn-clash', fingerprint: TINY_FINGERPRINT, minimap: false },
];
const page: typeof fetch = async () => new Response(null, { status: 404 });
const WEBP = webpFile([vp8l(1, 1)]);

function record(
  mapId: string,
  entryId: string,
  irVersion = IR,
  extra: Partial<MapsIndexEntry> = {},
): InstalledMapRecord {
  return {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'original',
    revision: '00000000-0000-0000-0000-000000000001',
    mapId,
    entryId,
    fingerprint: TINY_FINGERPRINT,
    irVersion,
    mapFormat: MAP_FORMAT_VERSION,
    languages: ['pol'],
    index: {
      id: mapId,
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      provenance: { kind: 'catalog', folder: entryId },
      ...extra,
    },
    installedAt: 1,
    size: 10,
    suffixes: ['.terrain.json'],
  };
}

const RUNNING: RunningContent = { build: 'build-1', pack: 'a'.repeat(64), irVersion: IR };
/** Another rules fingerprint than the one the installed files were verified for. */
const ANNOUNCED_RULES = 'd1'.repeat(32);
const LATER_REVISION = '00000000-0000-0000-0000-000000000002';
const EDITOR_MAP = '0b5c1c0e-6a0f-4d43-9a39-0c1d2e3f4a5b';

/** A map the editor saved under content version `irVersion`, its save finding `refused`; in the bin
 *  since `binnedAt`, null while in the library. */
function editorRecord(
  irVersion: number,
  refused: readonly CheckedStage[],
  mapId = EDITOR_MAP,
  binnedAt: number | null = null,
): InstalledMapRecord {
  return {
    ...record(mapId, mapId, irVersion, { provenance: { kind: 'user', folder: mapId } }),
    source: 'editor',
    editor: {
      width: 1,
      height: 1,
      copyOf: null,
      binnedAt,
      check: {
        pack: RUNNING.pack,
        release: '0.9.0',
        build: RUNNING.build,
        format: MAP_FORMAT_VERSION,
        refused,
      },
    },
  };
}

const stage = (
  name: CheckedStage['stage'],
  reason: CheckedStage['refusals'][number]['reason'],
  params: CheckedStage['refusals'][number]['params'],
): CheckedStage => ({ stage: name, refusals: [{ reason, params }], omitted: 0 });

async function storeWith(records: readonly InstalledMapRecord[]): Promise<InstalledMapStore> {
  const { storage } = memoryInstalledStorage();
  const store = createInstalledMapStore(storage, { budget: null });
  const byEntry = new Map<string, InstalledMapRecord[]>();
  for (const item of records) byEntry.set(item.entryId, [...(byEntry.get(item.entryId) ?? []), item]);
  for (const [entryId, maps] of byEntry) {
    await store.install(
      entryId,
      maps.map((item) => ({
        record: item,
        files: new Map([['.terrain.json', new TextEncoder().encode(JSON.stringify(TINY_MAP))]]),
      })),
    );
  }
  return store;
}

describe('the map source layer', () => {
  it("shows an installed map's own picture whether the store holds it as PNG or WebP, and no broken one", async () => {
    const { storage } = memoryInstalledStorage();
    const store = createInstalledMapStore(storage, { budget: null });
    const json = new TextEncoder().encode(JSON.stringify(TINY_MAP));
    for (const [mapId, extension, bytes] of [
      ['cn-png', '.png', PNG],
      ['cn-webp', '.webp', WEBP],
      ['cn-broken', '.png', new Uint8Array([1])],
    ] as const) {
      const picture = `.asset-${MENU_PICTURE}${extension}` as const;
      const item = {
        ...record(mapId, mapId, IR, { picture: MENU_PICTURE }),
        suffixes: ['.terrain.json', picture] as const,
      };
      const files = new Map([
        ['.terrain.json', json],
        [picture, bytes],
      ] as const);
      await store.install(mapId, [{ record: { ...item, suffixes: [...item.suffixes] }, files }]);
    }
    const registry = createMapSourceRegistry({
      shipped: async () => [],
      store: () => store,
      running: RUNNING,
    });
    const shown = (await registry.sources()).map((source) => [
      source.entry.id,
      source.pictureUrl?.startsWith('blob:'),
    ]);
    // A file that is not the picture its name says shows none.
    expect(shown).toEqual([
      ['cn-png', true],
      ['cn-webp', true],
      ['cn-broken', undefined],
    ]);
  });

  it('merges installed catalogue maps after the shipped ones, a shipped id winning', async () => {
    const store = await storeWith([
      record('cn-a', 'cn-a'),
      record('cn-clash', 'cn-clash'),
      record('cn-old', 'cn-old', IR - 1),
      { ...record('cn-format', 'cn-format'), mapFormat: MAP_FORMAT_VERSION + 1 },
    ]);
    const registry = createMapSourceRegistry({
      shipped: async () => shipped,
      store: () => store,
      running: RUNNING,
    });
    const sources = await registry.sources();
    expect(sources.map((source) => [source.entry.id, source.catalog?.entryId ?? null, source.stale])).toEqual(
      [
        ['wyspa', null, false],
        ['cn-clash', null, false],
        ['cn-a', 'cn-a', false],
        ['cn-old', 'cn-old', true],
        ['cn-format', 'cn-format', true],
      ],
    );
    expect(sources[2]?.entry.provenance).toEqual({ kind: 'catalog', folder: 'cn-a' });
  });

  it('keeps an editor map playable across a content version change, as a user map, and none in the bin', async () => {
    const authored = editorRecord(IR - 1, []);
    const binned = editorRecord(IR - 1, [], '1c6d2d1f-7b1a-4e54-8b4a-1d2e3f4a5b6c', 1);
    const store = await storeWith([authored, record('cn-old', 'cn-old', IR - 1), binned]);
    const registry = createMapSourceRegistry({
      shipped: async () => [],
      store: () => store,
      running: RUNNING,
    });

    const [saved, converted, ...more] = await registry.sources();
    expect(more).toEqual([]);
    expect(await registry.find(binned.mapId)).toBeNull();
    expect(saved).toMatchObject({ editor: true, stale: false, local: { entryId: authored.entryId } });
    expect(converted).toMatchObject({ stale: true });
    expect(converted?.editor).toBeUndefined();
    // Another map format is another matter: no build plays documents it cannot read, and the list
    // names the release that made them.
    const newer = await storeWith([{ ...authored, mapFormat: MAP_FORMAT_VERSION + 1 }]);
    const later = createMapSourceRegistry({ shipped: async () => [], store: () => newer, running: RUNNING });
    expect((await later.sources())[0]).toMatchObject({
      stale: false,
      refused: { kind: 'newer', release: '0.9.0' },
    });
  });

  it("lists an editor map its save found refused as a draft with the first stage's reasons", async () => {
    const seat = stage('playable', 'playable.personSeatWithoutUnit', { seat: 3 });
    const names = stage('contentNames', 'contentNames.missing', { kind: 'houseType', name: 'kuznia' });
    const refusedBy = async (stages: readonly CheckedStage[], running: RunningContent, irVersion = IR) => {
      const store = await storeWith([editorRecord(irVersion, stages)]);
      const [source] = await createMapSourceRegistry({
        shipped: async () => [],
        store: () => store,
        running,
      }).sources();
      return source?.refused;
    };
    expect(await refusedBy([seat], RUNNING)).toEqual({ kind: 'draft', stage: seat });
    expect(await refusedBy([names, seat], RUNNING)).toEqual({ kind: 'draft', stage: names });
    // The names hold for the content the save ran with; under another the start decides them.
    const otherPack = { ...RUNNING, pack: 'b'.repeat(64) };
    expect(await refusedBy([names, seat], otherPack)).toEqual({ kind: 'draft', stage: seat });
    expect(await refusedBy([names], otherPack)).toBeUndefined();
    expect(await refusedBy([names], RUNNING, IR - 1)).toBeUndefined();
    // Another build may check otherwise: none of the verdict holds, and the start decides.
    expect(await refusedBy([seat], { ...RUNNING, build: 'build-2' })).toBeUndefined();
    expect(await refusedBy([], RUNNING)).toBeUndefined();
  });

  it('serves an installed map from its store and every other map from the page', async () => {
    const store = await storeWith([record('cn-a', 'cn-a'), record('cn-old', 'cn-old', IR - 1)]);
    const registry = createMapSourceRegistry({
      shipped: async () => shipped,
      store: () => store,
      running: RUNNING,
    });
    expect(await loadTerrainMap('cn-a', await registry.fetchFor('cn-a', page))).toMatchObject({
      width: 1,
      height: 1,
    });
    // A map converted for another version is never read: it is re-downloaded, not translated.
    expect(await registry.fetchFor('cn-old', page)).toBe(page);
    expect(await registry.fetchFor('wyspa', page)).toBe(page);
    expect(await registry.fetchFor('unknown', page)).toBe(page);
    expect((await registry.find('CN-A'))?.catalog?.entryId).toBe('cn-a');
  });

  it('serves a map with the rules verified for the very files it serves, refusing them once replaced', async () => {
    // The catalogue's row may announce another fingerprint than the one the install verified.
    const store = await storeWith([record('cn-a', 'cn-a', IR, { fingerprint: ANNOUNCED_RULES })]);
    const registry = createMapSourceRegistry({
      shipped: async () => shipped,
      store: () => store,
      running: RUNNING,
    });
    const served = await registry.served('cn-a', page);
    expect(served.rules).toBe(TINY_FINGERPRINT);
    // The map is saved again between the read and the load of its files.
    await store.install('cn-a', [
      {
        record: { ...record('cn-a', 'cn-a'), revision: LATER_REVISION, fingerprint: ANNOUNCED_RULES },
        files: new Map([['.terrain.json', new TextEncoder().encode(JSON.stringify(TINY_MAP))]]),
      },
    ]);
    await expect(readMapFiles('cn-a', served.fetch, served.editorDocument)).rejects.toBeInstanceOf(
      InstalledMapChangedError,
    );
    expect(await registry.served('wyspa', page)).toEqual({
      fetch: page,
      editorDocument: false,
      rules: TINY_FINGERPRINT,
    });
    expect(await registry.served('unknown', page)).toEqual({
      fetch: page,
      editorDocument: false,
      rules: null,
    });
  });

  it("knows which installed map's store holds the editor's document, and that the shipped ones hold none", () => {
    const withEditor = { ...record('cn-a', 'cn-a'), suffixes: ['.terrain.json', '.editor.json'] as const };
    const installed = [withEditor, record('cn-b', 'cn-b')].map((item) => ({
      record: item,
      fetch: page,
      pictureUrl: null,
    }));
    const sources = mergeMapSources(shipped, installed, RUNNING, page);
    expect(sources.map((source) => [source.entry.id, source.editorDocument === true])).toEqual([
      ['wyspa', false],
      ['cn-clash', false],
      ['cn-a', true],
      ['cn-b', false],
    ]);
  });

  it('lists the shipped maps alone when the installed store fails or is missing', async () => {
    const broken: InstalledMapStore = {
      ...(await storeWith([])),
      list: async () => {
        throw new Error('quota');
      },
    };
    for (const store of [broken, null]) {
      const registry = createMapSourceRegistry({
        shipped: async () => shipped,
        store: () => store,
        running: RUNNING,
      });
      expect((await registry.sources()).map((source) => source.entry.id)).toEqual(['wyspa', 'cn-clash']);
    }
  });

  it('reads the installed maps on every call', async () => {
    const store = await storeWith([]);
    const registry = createMapSourceRegistry({
      shipped: async () => shipped,
      store: () => store,
      running: RUNNING,
    });
    expect(await registry.find('cn-new')).toBeNull();
    // Installed while a screen that names maps is open, such as the load list.
    await store.install('cn-new', [
      {
        record: record('cn-new', 'cn-new'),
        files: new Map([['.terrain.json', new TextEncoder().encode(JSON.stringify(TINY_MAP))]]),
      },
    ]);
    expect((await registry.find('cn-new'))?.catalog?.entryId).toBe('cn-new');
  });

  it('answers only its own map paths from stored bytes', async () => {
    const files = storedMapFetch('cn-a', async (suffix) =>
      suffix === '.terrain.json' ? new Uint8Array([123, 125]) : null,
    );
    const terrain = await files('/maps/cn-a.terrain.json');
    expect(terrain.headers.get('content-type')).toBe('application/json');
    expect(await terrain.text()).toBe('{}');
    expect((await files('/maps/cn-a.meta.json')).status).toBe(404);
    expect((await files('/maps/cn-b.terrain.json')).status).toBe(404);
    expect((await files('/ir.json')).status).toBe(404);
  });

  it("finds a sub-mission among its own pack's maps, a shipped map's among the shipped ones", async () => {
    const campaign = { campaign: { campaignId: 7, missionId: 2 } };
    const store = await storeWith([
      record('cn-pack-a', 'cn-pack-a'),
      record('cn-pack-a-2', 'cn-pack-a', IR, campaign),
      record('cn-pack-b', 'cn-pack-b'),
      record('cn-pack-b-2', 'cn-pack-b', IR, campaign),
    ]);
    const withShipped = [
      ...shipped,
      { id: 'base-2', fingerprint: TINY_FINGERPRINT, minimap: false, ...campaign },
    ];
    const registry = createMapSourceRegistry({
      shipped: async () => withShipped,
      store: () => store,
      running: RUNNING,
    });
    const sources = await registry.sources();
    const ids = (current: string) => subMissionPool(sources, current).map((source) => source.entry.id);
    expect(ids('cn-pack-a')).toEqual(['cn-pack-a', 'cn-pack-a-2']);
    expect(ids('cn-pack-b-2')).toEqual(['cn-pack-b', 'cn-pack-b-2']);
    expect(ids('wyspa')).toEqual(['wyspa', 'cn-clash', 'base-2']);
  });
});
