import { MAP_DOCUMENT_SUFFIXES, type MapFileSuffix } from '@open-northland/data/map-format';
import { encodeMapDat, encodeMapSize } from '@open-northland/formats/mapdat/index';
import { DEFAULT_IMPORT_LIMITS, MapImportError, type MapImportFailure } from '@open-northland/map-import';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONVERSION_VIEW, mapDat, plaintextMap, under } from '../../../../../map-import/test/support/maps.js';
import { testOpus } from '../../../../../map-import/test/support/opus.js';
import { LocalImportError } from '../../../../src/content/local-import/client.js';
import { prepareLocalImport } from '../../../../src/content/local-import/convert.js';
import type { LocalMapInput } from '../../../../src/content/local-import/input.js';
import {
  loadOriginal,
  type OriginalLoad,
  type OriginalLoadDeps,
  originalInput,
} from '../../../../src/entries/editor/map-file/original.js';
import { contents, libraryClientOver } from '../library/support.js';
import { PACK, SAVED, watchedStorage } from '../save/support.js';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});
afterEach(() => vi.unstubAllGlobals());

type Files = Record<string, string | Uint8Array>;

const bytesOf = (data: string | Uint8Array): Uint8Array<ArrayBuffer> =>
  typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
const folder = (name: string, files: Files): LocalMapInput => ({
  kind: 'folder',
  name,
  files: Object.entries(files).map(([path, data]) => ({ path, file: new Blob([bytesOf(data)]) })),
});
const archive = (name: string, files: Files): LocalMapInput => ({
  kind: 'archive',
  name,
  file: new Blob([
    new Uint8Array(zipSync(Object.fromEntries(Object.entries(files).map(([p, d]) => [p, bytesOf(d)])))),
  ]),
});
/** A lone file of `bytes`, as the file picker gives one. */
const file = (name: string, bytes: Uint8Array): LocalMapInput => ({
  kind: 'archive',
  name,
  file: new Blob([new Uint8Array(bytes)]),
});

let stamps = 0;
/** A library of its own and the entrance's steps over it; `choose` picks of several maps. */
function entrance(choose: OriginalLoadDeps['choose'] = async (prepared) => prepared.maps.map((_, at) => at)) {
  const watched = watchedStorage();
  const client = libraryClientOver(watched.open, CONVERSION_VIEW.joins);
  const deps: OriginalLoadDeps = {
    convert: (input, options) =>
      prepareLocalImport(input, { view: CONVERSION_VIEW, opus: testOpus, installedAt: 1, ...options }),
    choose,
    store: (converted, copy, taken) => client.importConverted(converted, copy, taken),
    copyStamp: () => ({
      id: `${String(++stamps).padStart(8, '0')}-5e6f-4a7b-8c9d-0e1f2a3b4c5d`,
      made: SAVED,
      pack: PACK,
    }),
    takenTitles: async () => [],
    saving: () => undefined,
  };
  const load = async (picked: LocalMapInput, signal?: AbortSignal): Promise<OriginalLoad> =>
    loadOriginal((await originalInput(picked)).input, deps, signal === undefined ? {} : { signal });
  return { watched, load, list: () => watched.open().store.list() };
}

/** The failure kind a load ended in, as the game's local import throws it. */
async function failure(promise: Promise<unknown>): Promise<MapImportFailure | string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof LocalImportError) return error.failure;
    if (error instanceof MapImportError) return error.kind;
    throw error;
  }
  throw new Error('the load ended without a failure');
}

/** The stored documents of library map `mapId` beside who the map is. */
async function documentsOf(watched: ReturnType<typeof watchedStorage>, mapId: string) {
  const { files } = await watched.storage.readMap(mapId);
  const read = new Map<MapFileSuffix, Uint8Array>(
    [...files].filter(([suffix]) => suffix !== MAP_DOCUMENT_SUFFIXES.meta),
  );
  return contents(read);
}

describe('an original-format map loaded from disk', () => {
  it('ends as one editor map of equal documents from its folder and its archive, and a second load as another', async () => {
    const { watched, load, list } = entrance();
    const fromFolder = await load(folder('Dolina', plaintextMap('Dolina')));
    const fromArchive = await load(archive('Dolina.zip', plaintextMap('Dolina')));
    if (fromFolder.kind !== 'one' || fromArchive.kind !== 'one') throw new Error('expected one map each');
    expect(fromArchive.map.mapId).not.toBe(fromFolder.map.mapId);
    expect(await documentsOf(watched, fromArchive.map.mapId)).toEqual(
      await documentsOf(watched, fromFolder.map.mapId),
    );
    const again = await load(folder('Dolina', plaintextMap('Dolina')));
    expect(again.kind).toBe('one');
    expect((await list()).length).toBe(3);
  });

  it('loads a lone map.dat as the terrain alone and says so in its notes', async () => {
    const { load } = entrance();
    expect(await originalInput(file('Wyspa.dat', mapDat()))).toMatchObject({
      lone: true,
      input: { kind: 'folder', name: 'map', files: [{ path: 'map.dat' }] },
    });
    const loaded = await load(file('Wyspa.dat', mapDat()));
    expect(loaded).toMatchObject({
      kind: 'one',
      notes: { lost: [{ kind: 'noScript' }, { kind: 'noTexts' }] },
    });
  });

  it('converts a lone map.dat and a folder whatever their names spell', async () => {
    const { load } = entrance();
    const long = 'Wyspa'.repeat(40);
    const cases: [string, LocalMapInput][] = [
      ['a lone map.dat of a Cyrillic name', file('Карта.dat', mapDat())],
      ['a lone map.dat of a name past an id', file(`${long}.dat`, mapDat())],
      ['a folder of a Cyrillic name', folder('Карта', plaintextMap('Dolina'))],
      ['a folder of a name past an id', folder(long, plaintextMap('Dolina'))],
    ];
    for (const [what, input] of cases) expect([what, (await load(input)).kind]).toEqual([what, 'one']);
  });

  it('lists the maps of a pack for the author, stores those chosen and names the one that did not convert', async () => {
    const asked: string[][] = [];
    const { load, list } = entrance(async (prepared) => {
      asked.push(
        prepared.source.record.maps.map((map) => map.folder),
        [...prepared.skipped],
      );
      return [1];
    });
    const loaded = await load(
      archive('Kampania.zip', {
        ...under('Pierwsza', plaintextMap('Pierwsza')),
        ...under('Druga', plaintextMap('Druga')),
        ...under('Zepsuta', { ...plaintextMap('Zepsuta'), 'map.dat': mapDat().slice(0, 40) }),
      }),
    );
    expect(asked).toEqual([['Druga', 'Pierwsza'], ['Zepsuta']]);
    expect(loaded).toMatchObject({
      kind: 'several',
      maps: [
        { kind: 'stored', map: { title: { pol: 'Pierwsza' } } },
        { kind: 'unconverted', folder: 'Zepsuta' },
      ],
    });
    expect((await list()).length).toBe(1);
  });

  it('stores nothing when the author chooses no map of several', async () => {
    const { load, list } = entrance(async () => []);
    const files = { ...under('A', plaintextMap('A')), ...under('B', plaintextMap('B')) };
    expect(await load(folder('Paczka', files))).toEqual({ kind: 'none' });
    expect(await list()).toEqual([]);
  });

  it('keeps every hostile input to a refusal of the game’s import, the library as it was', async () => {
    const { load, list } = entrance();
    const huge = encodeMapDat([
      { tag: 'lsiz', version: 1, payload: encodeMapSize({ width: 2000, height: 2000 }) },
    ]);
    const endless = '[MissionData]\ngoal "timePassed" 1\n'.repeat(70_000);
    const declared = new Blob([new Uint8Array(1)]);
    Object.defineProperty(declared, 'size', { value: DEFAULT_IMPORT_LIMITS.archiveBytes + 1 });
    const cases: [string, LocalMapInput, MapImportFailure][] = [
      ['an archive without a map', archive('zdjecia.zip', { 'readme.txt': 'nic' }), 'no-map'],
      [
        'a folder without map.dat',
        folder('Pusty', { 'text/pol/strings.ini': '[text]\nstring "X"\n' }),
        'no-map',
      ],
      [
        'a file of no archive kind',
        file('zdjecie.png', Uint8Array.of(0x89, 0x50, 0x4e, 0x47)),
        'unsupported-archive',
      ],
      ['a map.dat declaring more cells than a map holds', file('olbrzym.dat', huge), 'too-large'],
      ['a truncated map.dat', file('urwana.dat', mapDat().slice(0, 40)), 'decode-failed'],
      [
        'a script no document holds',
        folder('Bez konca', { ...plaintextMap('Bez konca'), 'mission.inc': endless }),
        'decode-failed',
      ],
      [
        'an entry that climbs out of the archive',
        archive('sztuczka.zip', { '../obok/map.dat': mapDat() }),
        'unsupported-archive',
      ],
      [
        'an archive over the import limit',
        { kind: 'archive', name: 'wielka.zip', file: declared },
        'too-large',
      ],
    ];
    for (const [what, input, kind] of cases) expect([what, await failure(load(input))]).toEqual([what, kind]);
    expect(await list()).toEqual([]);
  });

  it('converts texts in any single-byte encoding and leaves a large file beside the map unread', async () => {
    const { load } = entrance();
    // The Windows-1250 bytes of „Łąka”, which are no UTF-8.
    const strings = Uint8Array.of(
      ...new TextEncoder().encode('[text]\nstring "'),
      0xa3,
      0xb9,
      0x6b,
      0x61,
      ...new TextEncoder().encode('"\n'),
    );
    const files = {
      ...plaintextMap('x'),
      'text/pol/strings.ini': strings,
      'notatki/wideo.avi': new Uint8Array(40 * 1024 * 1024),
    };
    const loaded = await load(folder('Laka', files));
    expect(loaded.kind).toBe('one');
  });

  it('stops before the library takes anything once cancelled', async () => {
    const { load, list } = entrance();
    const cancel = new AbortController();
    cancel.abort();
    await expect(load(folder('Dolina', plaintextMap('Dolina')), cancel.signal)).rejects.toThrow();
    expect(await list()).toEqual([]);
  });
});
