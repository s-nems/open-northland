import {
  INSTALLED_MAP_RECORD_VERSION,
  type InstalledMapRecord,
} from '@open-northland/content/map-source/index';
import type { CatalogConvertedMap, CatalogEntry, MapTextLanguage } from '@open-northland/data';
import { catalogBrowseEntry } from '@open-northland/data';
import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  catalogEntry,
  MENU_PICTURE,
  TINY_CATALOG_FINGERPRINT,
} from '../../../../../content/test/support/catalog-maps.js';
import { titleKey } from '../../../../src/entries/main-menu/catalogue/fold.js';
import {
  catalogueRow as browseRow,
  type CatalogueRow,
  canDownload,
  mainCatalogMap,
  shippedMaps,
} from '../../../../src/entries/main-menu/catalogue/model.js';
import {
  type CatalogueQuery,
  DEFAULT_CATALOGUE_QUERY,
  queryRows,
} from '../../../../src/entries/main-menu/catalogue/query.js';
import { seats } from '../../../support/mock-catalogue-api.js';

const catalogueRow = (
  entry: CatalogEntry,
  ...args: Parameters<typeof browseRow> extends [unknown, ...infer Rest] ? Rest : never
) => browseRow(catalogBrowseEntry(entry), ...args);

const IR = 9;
const KIB = 1024;
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function converted(id: string, mapIds: readonly string[] = [id], irVersion = IR): CatalogEntry {
  const entry = catalogEntry(id, mapIds);
  if (entry.conversion?.verdict !== 'ok') throw new Error('fixture');
  return { ...entry, conversion: { ...entry.conversion, irVersion } };
}

function installed(
  mapId: string,
  entryId: string,
  irVersion = IR,
  fingerprint = TINY_CATALOG_FINGERPRINT,
  languages: readonly MapTextLanguage[] = ['pol'],
): InstalledMapRecord {
  return {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'original',
    revision: '00000000-0000-0000-0000-000000000001',
    mapId,
    entryId,
    fingerprint,
    irVersion,
    mapFormat: MAP_FORMAT_VERSION,
    languages,
    index: {
      id: mapId,
      fingerprint: TINY_CATALOG_FINGERPRINT,
      minimap: false,
      provenance: { kind: 'catalog', folder: entryId },
    },
    installedAt: 1,
    size: KIB,
    suffixes: ['.json'],
  };
}

/** A converted single-map entry with the map's seats, languages and size set. */
function mapEntry(
  id: string,
  overrides: Partial<CatalogEntry> = {},
  map: { players?: number; languages?: CatalogConvertedMap['languages']; side?: number } = {},
): CatalogEntry {
  const entry = converted(id);
  if (entry.conversion?.verdict !== 'ok') throw new Error('fixture');
  const [first] = entry.conversion.maps;
  if (first === undefined) throw new Error('fixture');
  const side = map.side ?? 1;
  const only: CatalogConvertedMap = {
    ...first,
    languages: map.languages ?? first.languages,
    cells: { width: side, height: side },
    index: { ...first.index, ...(map.players === undefined ? {} : { players: seats(map.players) }) },
  };
  return { ...entry, conversion: { ...entry.conversion, maps: [only] }, ...overrides };
}

const ids = (rows: readonly CatalogueRow[]): string[] => rows.map((row) => row.entry.id);
const rowsOf = (entries: readonly CatalogEntry[], records: readonly InstalledMapRecord[] = []) =>
  entries.map((entry) => catalogueRow(entry, records, IR, MAP_FORMAT_VERSION));

describe('catalogue rows', () => {
  it("reads each entry's state from the server and the installed maps", () => {
    const status = (entry: CatalogEntry, records: InstalledMapRecord[] = []) =>
      catalogueRow(entry, records, IR, MAP_FORMAT_VERSION).status;
    expect(
      status(
        catalogEntry('x', [], { file: { kind: 'external', url: 'https://x.test' }, conversion: undefined }),
      ),
    ).toBe('external');
    expect(status(catalogEntry('x', [], { conversion: undefined }))).toBe('pending');
    expect(status(catalogEntry('x', [], { conversion: { verdict: 'pending' } }))).toBe('pending');
    const unpackFailed = { verdict: 'failed', reason: 'unsupported-archive', message: 'm' } as const;
    expect(status(catalogEntry('x', [], { conversion: unpackFailed }))).toBe('failed');
    expect(
      status(
        catalogEntry('x', [], {
          file: { kind: 'archive', bytes: KIB, path: '/v1/maps/x/file' },
          conversion: unpackFailed,
        }),
      ),
    ).toBe('manual');
    expect(status(converted('x', ['x'], IR + 1))).toBe('gameTooOld');
    expect(status(converted('x', ['x'], IR - 1))).toBe('serverTooOld');
    expect(status(converted('x'))).toBe('available');
    expect(status(converted('x'), [installed('x', 'x')])).toBe('installed');
    expect(status(converted('x'), [installed('x', 'x', IR, 'e'.repeat(64))])).toBe('updatable');
    // A translation overlay added a language on the server: same documents, new text.
    expect(status(mapEntry('x', {}, { languages: ['pol', 'chs'] }), [installed('x', 'x')])).toBe('updatable');
    expect(
      status(mapEntry('x', {}, { languages: ['pol', 'chs'] }), [
        installed('x', 'x', IR, TINY_CATALOG_FINGERPRINT, ['pol', 'chs']),
      ]),
    ).toBe('installed');
    expect(status(converted('x'), [installed('x', 'x', IR, TINY_CATALOG_FINGERPRINT, ['pol', 'chs'])])).toBe(
      'updatable',
    );
    expect(status(converted('x'), [installed('x', 'x', IR - 1)])).toBe('redownload');
    // Installed for this build, the map stays playable while the server re-converts it.
    expect(status(catalogEntry('x', [], { conversion: { verdict: 'pending' } }), [installed('x', 'x')])).toBe(
      'installed',
    );
    expect(canDownload('redownload') && canDownload('updatable') && !canDownload('pending')).toBe(true);
  });

  it('shows a pack by its main map, counts the rest and joins their seats and languages', () => {
    const entry = converted('cn-pack', ['cn-pack-2', 'cn-pack', 'cn-pack-3']);
    if (entry.conversion?.verdict !== 'ok') throw new Error('fixture');
    const [a, b, c] = entry.conversion.maps;
    if (a === undefined || b === undefined || c === undefined) throw new Error('fixture');
    const pack: CatalogEntry = {
      ...entry,
      conversion: {
        ...entry.conversion,
        maps: [
          {
            ...a,
            languages: ['ger'],
            cells: { width: 250, height: 250 },
            index: { ...a.index, players: seats(4) },
          },
          { ...b, languages: ['pol', 'eng'], index: { ...b.index, players: seats(2) } },
          { ...c, index: { ...c.index, players: seats(4) } },
        ],
      },
    };
    const row = catalogueRow(pack, [], IR, MAP_FORMAT_VERSION);
    expect(row.mainMapId).toBe('cn-pack-2');
    expect(row.subMapCount).toBe(2);
    expect(row.playerCounts).toEqual([2, 4]);
    expect(row.languages).toEqual(['pol', 'eng', 'ger']);
    expect(row.size).toBe('large');
    const allSub = entry.conversion.maps.map((map) => ({
      ...map,
      index: { ...map.index, campaign: { campaignId: 1, missionId: 1 } },
    }));
    expect(mainCatalogMap(allSub)?.mapId).toBe('cn-pack-2');
    const played = catalogueRow(
      converted('two', ['a', 'b']),
      [installed('a', 'two'), installed('b', 'two')],
      IR,
      MAP_FORMAT_VERSION,
    );
    expect(played.playableMapId).toBe('a');
  });
});

describe('catalogue rows against the shipped maps', () => {
  const OTHER = 'e'.repeat(64);
  const shippedRow = (id: string, fingerprint = TINY_CATALOG_FINGERPRINT) => ({
    id,
    fingerprint,
    picture: MENU_PICTURE,
    minimap: true,
    name: { pol: id.toUpperCase() },
  });
  const shipped = shippedMaps([shippedRow('wyspa'), shippedRow('glowna'), shippedRow('zmieniona', OTHER)]);
  /** A converted entry whose maps came from `folders`, each fingerprinted as the tiny map. */
  const fromFolders = (id: string, folders: readonly string[]): CatalogEntry => {
    const entry = converted(
      id,
      folders.map((folder) => `${id}-${folder}`),
    );
    if (entry.conversion?.verdict !== 'ok') throw new Error('fixture');
    const maps = entry.conversion.maps.map((map, i) => ({ ...map, folder: folders[i] ?? map.folder }));
    return { ...entry, conversion: { ...entry.conversion, maps } };
  };
  const row = (entry: CatalogEntry, records: InstalledMapRecord[] = []) =>
    catalogueRow(entry, records, IR, MAP_FORMAT_VERSION, shipped);

  it('plays a map the game ships in the same version from the shipped copy', () => {
    const same = row(fromFolders('cn-wyspa', ['wyspa']));
    expect(same.status).toBe('inGame');
    expect(same.playableMapId).toBe('wyspa');
    expect(same.playableIndex?.id).toBe('wyspa');
    expect(same.shipped).toMatchObject({ index: { id: 'wyspa' }, sameVersion: true });
    expect(canDownload(same.status)).toBe(false);
  });

  it('offers the catalogue copy of a shipped map in another version, or of a partly shipped pack', () => {
    const changed = row(fromFolders('cn-zmieniona', ['zmieniona']));
    expect(changed.status).toBe('inGameChanged');
    expect(changed.playableMapId).toBeNull();
    expect(changed.shipped).toMatchObject({ index: { id: 'zmieniona' }, sameVersion: false });
    expect(canDownload(changed.status)).toBe(true);
    const partly = row(fromFolders('cn-pack', ['glowna', 'glowna_sub1']));
    expect(partly.status).toBe('inGameChanged');
    expect(partly.shipped).toMatchObject({ index: { id: 'glowna' }, sameVersion: true });
    const whole = row(fromFolders('cn-two', ['wyspa', 'glowna']));
    expect(whole.status).toBe('inGame');
  });

  it('meets a shipped map that joined its sub-mission maps by its main map, its joined maps covered', () => {
    const joined = {
      ...shippedRow('dolina', OTHER),
      joined: {
        mainFingerprint: TINY_CATALOG_FINGERPRINT,
        subMaps: [{ id: 's1' as const, mapId: 'dolina_sub', folder: 'maps/community/Dolina_sub' }],
      },
    };
    const rows = (folders: readonly string[], listed = joined) =>
      catalogueRow(fromFolders('cn-dolina', folders), [], IR, MAP_FORMAT_VERSION, shippedMaps([listed]));
    expect(rows(['dolina', 'dolina_sub']).status).toBe('inGame');
    expect(rows(['dolina_sub']).shipped).toMatchObject({ index: { id: 'dolina' }, sameVersion: true });
    const changedMain = { ...joined, joined: { ...joined.joined, mainFingerprint: OTHER } };
    expect(rows(['dolina', 'dolina_sub'], changedMain).status).toBe('inGameChanged');
  });
});

describe('catalogue query', () => {
  const entries = [
    mapEntry(
      'cn-burza',
      {
        title: 'Burza piaskowa',
        author: 'Żółw',
        kind: 'multi',
        likeCount: 30,
        downloadCount: 100,
        publishedAt: '2024-01-01T00:00:00.000Z',
        updatedAt: '2026-05-01T00:00:00.000Z',
        fullDescription: 'Pustynia\nz oazami',
      },
      { players: 4, languages: ['pol', 'eng'], side: 250 },
    ),
    mapEntry(
      'cn-dolina',
      {
        title: 'Dolina',
        author: 'Ania',
        kind: 'single',
        series: true,
        likeCount: 30,
        downloadCount: 500,
        publishedAt: '2025-06-01T00:00:00.000Z',
        updatedAt: '2025-06-01T00:00:00.000Z',
      },
      { players: 1, languages: ['ger'], side: 100 },
    ),
    mapEntry(
      'cn-atak',
      {
        title: 'Atak',
        author: 'Bartek',
        kind: 'campaign',
        likeCount: 5,
        downloadCount: 900,
        publishedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        shortDescription: 'Obrona twierdzy',
      },
      { players: 2, languages: ['pol'], side: 180 },
    ),
    catalogEntry('cn-link', [], {
      title: 'Link',
      author: 'Ania',
      kind: 'other',
      categoryLabel: 'Narzędzia',
      file: { kind: 'external', url: 'https://example.test/map' },
      conversion: undefined,
    }),
    catalogEntry('cn-zepsuta', [], {
      title: 'Zepsuta',
      conversion: { verdict: 'failed', reason: 'download-failed', message: 'm' },
    }),
    catalogEntry('cn-reczna', [], {
      title: 'Ręczna',
      file: { kind: 'archive', bytes: KIB, path: '/v1/maps/cn-reczna/file' },
      conversion: { verdict: 'failed', reason: 'decode-failed', message: 'm' },
    }),
  ];
  const rows = rowsOf(entries, [
    installed('cn-dolina', 'cn-dolina'),
    installed('cn-atak', 'cn-atak', IR, 'e'.repeat(64)),
  ]);
  const run = (patch: Partial<CatalogueQuery>, among: readonly CatalogueRow[] = rows) =>
    ids(queryRows(among, { ...DEFAULT_CATALOGUE_QUERY, ...patch }, compare));

  it('orders by each sort, the newest first by default', () => {
    const playable = rows.slice(0, 3);
    expect(run({}, playable)).toEqual(run({ sort: 'newest' }, playable));
    expect(run({ sort: 'downloaded' }, playable)).toEqual(['cn-atak', 'cn-dolina', 'cn-burza']);
    expect(run({ sort: 'liked' }, playable)).toEqual(['cn-dolina', 'cn-burza', 'cn-atak']);
    expect(run({ sort: 'newest' }, playable)).toEqual(['cn-atak', 'cn-dolina', 'cn-burza']);
    expect(run({ sort: 'updated' }, playable)).toEqual(['cn-burza', 'cn-atak', 'cn-dolina']);
    expect(run({ sort: 'title' }, playable)).toEqual(['cn-atak', 'cn-burza', 'cn-dolina']);
    expect(run({ sort: 'author' }, playable)).toEqual(['cn-dolina', 'cn-atak', 'cn-burza']);
  });

  it('narrows by kind, series, seats, language, size and author', () => {
    expect(run({ kind: 'campaign' })).toEqual(['cn-atak']);
    expect(run({ seriesOnly: true })).toEqual(['cn-dolina']);
    expect(run({ players: '4' })).toEqual(['cn-burza']);
    expect(run({ language: 'pol' })).toEqual(['cn-atak', 'cn-burza']);
    expect(run({ size: 'small' })).toEqual(['cn-dolina']);
    expect(run({ size: 'medium' })).toEqual(['cn-atak']);
    expect(run({ size: 'large' })).toEqual(['cn-burza']);
    expect(run({ size: 'huge' })).toEqual([]);
    expect(run({ author: 'Żółw' })).toEqual(['cn-burza']);
    expect(run({ author: 'zolw' })).toEqual(['cn-burza']);
    expect(run({ author: 'Żół' })).toEqual([]);
  });

  it('searches every word in title, author and both descriptions, without diacritics', () => {
    expect(run({ text: 'burza' })).toEqual(['cn-burza']);
    expect(run({ text: 'ZÓŁW' })).toEqual(['cn-burza']);
    expect(run({ text: 'oazami pustynia' })).toEqual(['cn-burza']);
    expect(run({ text: 'twierdzy' })).toEqual(['cn-atak']);
    expect(run({ text: 'twierdzy burza' })).toEqual([]);
    expect(titleKey('PDP : 01 WRÓG NA NASZEJ ZIEMI')).toBe(titleKey('PDP 01: Wróg na naszej ziemi'));
  });
});
