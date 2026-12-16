import {
  INSTALLED_MAP_RECORD_VERSION,
  type InstalledMapRecord,
} from '@open-northland/content/map-source/installed';
import { createInstalledMapStore, type StoredInventory } from '@open-northland/content/map-source/store';
import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { memoryInstalledStorage } from '../../../../content/test/support/catalog-maps.js';
import { BIN_KEEPS_DAYS, libraryShelf, shownCards } from '../../../src/editor/library/cards.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-11-27T10:00:00Z');
const FINGERPRINT = 'a'.repeat(64);
const COLLATOR = new Intl.Collator('pl', { sensitivity: 'base', numeric: true });
/** The build and content the records' verdicts were found under. */
const RUNNING = { build: null, pack: null, irVersion: 1 };

function authored(
  mapId: string,
  name: string,
  facts: Partial<NonNullable<InstalledMapRecord['editor']>> = {},
  more: Partial<InstalledMapRecord> = {},
): InstalledMapRecord {
  return {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'editor',
    revision: '00000000-0000-4000-8000-000000000001',
    mapId,
    entryId: mapId,
    fingerprint: FINGERPRINT,
    irVersion: 1,
    mapFormat: MAP_FORMAT_VERSION,
    languages: ['pol'],
    index: {
      id: mapId,
      fingerprint: FINGERPRINT,
      minimap: false,
      provenance: { kind: 'user', folder: mapId },
      name: { pol: name, eng: `${name} EN` },
    },
    installedAt: NOW - DAY,
    size: 1024,
    suffixes: ['.json'],
    editor: {
      width: 120,
      height: 80,
      copyOf: null,
      binnedAt: null,
      check: { pack: null, release: '0.9.0', build: null, format: MAP_FORMAT_VERSION, refused: [] },
      ...facts,
    },
    ...more,
  };
}

const inventory = (
  maps: readonly InstalledMapRecord[],
  more: Partial<StoredInventory> = {},
): StoredInventory => ({
  maps,
  unreadable: [],
  missing: new Map(),
  ...more,
});

describe('what „Moje mapy” lists', () => {
  it('reads a card off the record alone: name, version, kind, size, seats, last save, bytes and the map it copies', () => {
    const shelf = libraryShelf(
      inventory([
        authored(
          'a',
          'Dolina',
          { copyOf: 'walhalla' },
          {
            index: {
              ...authored('a', 'Dolina').index,
              version: { label: '4.0', changed: true },
              mapTypes: [6, 5],
              players: [
                {
                  player: 0,
                  tribeId: 1,
                  colorId: 0,
                  type: 'human',
                  claimable: true,
                  hidden: false,
                  aiAllowed: true,
                  noneAllowed: false,
                  hasComputerControl: false,
                },
                {
                  player: 1,
                  tribeId: 1,
                  colorId: 1,
                  type: 'ai',
                  claimable: false,
                  hidden: true,
                  aiAllowed: true,
                  noneAllowed: false,
                  hasComputerControl: true,
                },
              ],
            },
          },
        ),
        authored('b', 'Wąwóz', { copyOf: 'a' }),
        authored('c', 'Bez źródła', { copyOf: 'gone' }),
      ]),
      {
        now: NOW,
        openMapId: 'b',
        language: 'pol',
        running: RUNNING,
        gameMapName: (id) => (id === 'walhalla' ? { pol: 'Walhalla' } : undefined),
      },
    );
    expect(
      shelf.maps.map(({ name, version, kind, width, height, players, bytes, copyOf, open, missing }) => ({
        name,
        version,
        kind,
        width,
        height,
        players,
        bytes,
        copyOf,
        open,
        missing,
      })),
    ).toEqual([
      {
        name: 'Dolina',
        version: { label: '4.0', changed: true },
        kind: 'skirmish',
        width: 120,
        height: 80,
        players: 1,
        bytes: 1024,
        copyOf: 'Walhalla',
        open: false,
        missing: [],
      },
      {
        name: 'Wąwóz',
        version: null,
        kind: 'scenario',
        width: 120,
        height: 80,
        players: 0,
        bytes: 1024,
        copyOf: 'Dolina',
        open: true,
        missing: [],
      },
      {
        name: 'Bez źródła',
        version: null,
        kind: 'scenario',
        width: 120,
        height: 80,
        players: 0,
        bytes: 1024,
        copyOf: '',
        open: false,
        missing: [],
      },
    ]);
  });

  it('tells a draft, whose „Zagraj” waits, by the verdict its last save found under this build', () => {
    const refused = [
      {
        stage: 'playable' as const,
        refusals: [{ reason: 'playable.personSeatWithoutUnit' as const, params: { seat: 0 } }],
        omitted: 0,
      },
    ];
    const check = { pack: null, release: '0.9.0', build: null, format: MAP_FORMAT_VERSION, refused };
    const deps = { now: NOW, openMapId: '', language: 'pol' as const, gameMapName: () => undefined };
    const records = inventory([authored('a', 'Dolina'), authored('b', 'Szkic', { check })]);
    const drafts = (running: typeof RUNNING | { build: string; pack: null; irVersion: number }) =>
      libraryShelf(records, { ...deps, running }).maps.map((card) => card.draft);
    expect(drafts(RUNNING)).toEqual([false, true]);
    // Another build may check otherwise: its verdict is not read, and the start decides.
    expect(drafts({ ...RUNNING, build: 'other' })).toEqual([false, false]);
  });

  it('keeps maps in the bin apart, and lets one go once its time there ran out', () => {
    const fresh = authored('fresh', 'Świeża', { binnedAt: NOW - DAY });
    const old = authored('old', 'Stara', { binnedAt: NOW - BIN_KEEPS_DAYS * DAY });
    const shelf = libraryShelf(inventory([fresh, old, authored('kept', 'Na półce')]), {
      now: NOW,
      openMapId: '',
      language: 'pol',
      running: RUNNING,
      gameMapName: () => undefined,
    });
    expect(shelf.maps.map((card) => card.name)).toEqual(['Na półce']);
    expect(shelf.bin.map((card) => [card.name, card.leavesAt])).toEqual([
      ['Świeża', NOW + (BIN_KEEPS_DAYS - 1) * DAY],
    ]);
    expect(shelf.expired).toEqual([old]);
    // The map open in the editor stays in the bin whoever binned it, however long ago.
    const open = libraryShelf(inventory([old]), {
      now: NOW,
      openMapId: 'old',
      language: 'pol',
      running: RUNNING,
      gameMapName: () => undefined,
    });
    expect([open.expired, open.bin.map((card) => card.record.mapId)]).toEqual([[], ['old']]);
  });

  it('reads a map dated past what a date holds as broken, through the store, and lists the others', async () => {
    const { storage, records } = memoryInstalledStorage();
    const kept = authored('kept', 'Dobra');
    records.set('kept', kept);
    records.set('future', authored('future', 'Z daleka', {}, { installedAt: Number.MAX_SAFE_INTEGER }));
    records.set('binned', authored('binned', 'Wyrzucona', { binnedAt: Number.MAX_SAFE_INTEGER }));
    const store = createInstalledMapStore(storage, { budget: null });
    const shelf = libraryShelf(await store.inventory(), {
      now: NOW,
      openMapId: '',
      language: 'pol',
      running: RUNNING,
      gameMapName: () => undefined,
    });
    expect(shelf.maps.map((card) => card.name)).toEqual(['Dobra']);
    expect(shelf.unreadable.map(({ mapId, why }) => [mapId, why]).sort()).toEqual([
      ['binned', 'broken'],
      ['future', 'broken'],
    ]);
  });

  it('says what is wrong per map, and never throws on a hostile store', () => {
    const lacking = authored('lacking', 'Bez plików');
    const shelf = libraryShelf(
      inventory([lacking], {
        missing: new Map([['lacking', ['.script.json']]]),
        unreadable: [
          {
            mapId: 'newer',
            why: 'newer',
            raw: { source: 'editor', index: { name: { pol: 'Z przyszłości' } } },
            reproducible: false,
          },
          {
            mapId: 'older',
            why: 'older',
            raw: { source: 'editor', index: { name: 'not a name' } },
            reproducible: false,
          },
          { mapId: 'broken', why: 'broken', raw: { source: 'editor', index: null }, reproducible: false },
          // A download comes back from the catalogue; anything else is the player's own.
          { mapId: 'download', why: 'broken', raw: { source: 'original' }, reproducible: true },
          { mapId: 'junk', why: 'broken', raw: 42, reproducible: false },
        ],
      }),
      { now: NOW, openMapId: '', language: 'pol', running: RUNNING, gameMapName: () => undefined },
    );
    expect(shelf.maps[0]?.missing).toEqual(['.script.json']);
    expect(shelf.unreadable).toEqual([
      { mapId: 'newer', name: 'Z przyszłości', why: 'newer' },
      { mapId: 'older', name: null, why: 'older' },
      { mapId: 'broken', name: null, why: 'broken' },
      { mapId: 'junk', name: null, why: 'broken' },
    ]);
    const unknown = libraryShelf(inventory([lacking], { missing: null }), {
      now: NOW,
      openMapId: '',
      language: 'pol',
      running: RUNNING,
      gameMapName: () => undefined,
    });
    expect(unknown.maps[0]?.missing).toBeNull();
  });

  it('finds a map by any language of its name, without diacritics, and lists it last saved first or by name', () => {
    const shelf = libraryShelf(
      inventory([
        authored('a', 'Żółta dolina', {}, { installedAt: NOW - 3 * DAY }),
        authored('b', 'Ażur', {}, { installedAt: NOW - DAY }),
        authored('c', 'Mapa 10', {}, { installedAt: NOW - 2 * DAY }),
        authored('d', 'Mapa 9', {}, { installedAt: NOW - 2 * DAY }),
      ]),
      { now: NOW, openMapId: '', language: 'pol', running: RUNNING, gameMapName: () => undefined },
    );
    const names = (query: string, order: 'recent' | 'name') =>
      shownCards(shelf.maps, query, order, COLLATOR, (card) => card.savedAt).map((card) => card.name);
    expect(names('', 'recent')).toEqual(['Ażur', 'Mapa 9', 'Mapa 10', 'Żółta dolina']);
    expect(names('', 'name')).toEqual(['Ażur', 'Mapa 9', 'Mapa 10', 'Żółta dolina']);
    expect(names('zolta', 'recent')).toEqual(['Żółta dolina']);
    expect(names('EN dolina', 'recent')).toEqual(['Żółta dolina']);
    expect(names('nic', 'name')).toEqual([]);
  });
});
