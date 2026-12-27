// @vitest-environment jsdom
import { MapNotTrashedError } from '@open-northland/content/map-source/installed';
import { type MapsFolderListing, NO_MAPS_FOLDER } from '@open-northland/content/map-source/maps-folder';
import { createInstalledMapStore, type InstalledMapStore } from '@open-northland/content/map-source/store';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES } from '../../../editor/test/fixtures/map.js';
import { LOWERING } from '../../../editor/test/io/support.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';
import { BIN_KEEPS_DAYS } from '../../src/library/cards.js';
import { createLibraryClient } from '../../src/library/client.js';
import { createLibrary, type Library, type LibraryDeps } from '../../src/library/view.js';
import {
  COPY_ID,
  copiedModel,
  directLink,
  PACK,
  SAVED,
  saverOf,
  storeRevision,
  watchedStorage,
} from '../save/support.js';
import { stubObjectUrls } from '../support/game-sounds.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-11-27T10:00:00Z');
const OTHER_ID = '3d4e5f60-7182-4c9d-8e0f-2a3b4c5d6e7f';
const COPY_OF_COPY = '4e5f6071-8293-4dae-9f10-3b4c5d6e7f80';

const settled = (check: () => void | Promise<void>): Promise<void> => vi.waitFor(check, { interval: 1 });

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** A library of two saved maps, the first open in the editor; `more` replaces what the library reads
 *  and writes through, given the library's own store. */
async function twoMaps(more: (store: InstalledMapStore) => Partial<LibraryDeps> = () => ({})): Promise<{
  store: InstalledMapStore;
  library: Library;
  opened: string[];
  played: string[];
}> {
  const { storage, open } = watchedStorage();
  await saverOf(copiedModel(), false, () => directLink(open)).save();
  await saverOf(copiedModel(), false, () => directLink(open)).saveCopy({
    id: OTHER_ID,
    made: SAVED,
    pack: PACK,
  });
  const store = createInstalledMapStore(storage, { budget: null });
  const opened: string[] = [];
  const played: string[] = [];
  const library = createLibrary({
    words,
    scale: () => 1,
    store: () => store,
    openMapId: () => COPY_ID,
    saveOpenMap: async () => true,
    reopen: (mapId) => opened.push(mapId),
    gameMapName: () => undefined,
    worker: createLibraryClient({
      connect: () => {
        throw new Error('no copies here');
      },
      content: LOWERING,
      names: CONTENT_NAMES,
      desktopPort: () => null,
      revision: storeRevision,
    }),
    copyStamp: () => null,
    takenTitles: async () => [],
    exportOpenMap: async () => undefined,
    revision: storeRevision,
    now: () => NOW,
    kept: async () => false,
    mapsFolder: null,
    open: (mapId) => opened.push(mapId),
    openMapVersions: null,
    play: (mapId) => played.push(mapId),
    playInPlace: () => undefined,
    start: { newMap: () => undefined, copyGameMap: () => undefined, campaigns: () => undefined },
    leave: () => undefined,
    closeLabel: words.library.close,
    closed: () => undefined,
    ...more(store),
  });
  return { store, library, opened, played };
}

const cards = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('.editor-library .editor-card'),
];
/** The line the library shows in place of cards, undefined for none. */
const emptyText = (): string | undefined =>
  document.querySelector('.editor-library .editor-library__empty')?.textContent ?? undefined;
const cardOf = (mapId: string): HTMLElement | undefined =>
  cards().find((card) => card.dataset.mapId === mapId);
const press = (within: Element | undefined, label: string): void => {
  const found = [...(within ?? document).querySelectorAll<HTMLButtonElement>('button')].find(
    (node) => node.textContent === label || node.getAttribute('aria-label') === label,
  );
  if (found === undefined) throw new Error(`no button „${label}”`);
  found.focus();
  found.click();
};

describe('„Moje mapy”', () => {
  it('lists the maps, opens another through the way that asks first, and refuses to remove the open one', async () => {
    const { library, opened } = await twoMaps();
    library.show();
    await settled(() => expect(cards()).toHaveLength(2));
    expect(document.querySelector('.editor-library__note')?.hasAttribute('hidden')).toBe(false);
    const remove = [...(cardOf(COPY_ID)?.querySelectorAll('button') ?? [])].find(
      (node) => node.getAttribute('aria-label') === 'Usuń',
    );
    expect(remove?.getAttribute('aria-disabled')).toBe('true');
    remove?.click();
    press(cardOf(OTHER_ID), 'Otwórz');
    expect(opened).toEqual([OTHER_ID]);
    press(cardOf(COPY_ID), 'Otwórz');
    expect(library.shown).toBe(false);
  });

  it('opens the versions of the open map in the editor, and of another map over the library', async () => {
    const versions: string[] = [];
    const { library } = await twoMaps(() => ({ openMapVersions: () => versions.push('open map') }));
    library.show();
    await settled(() => expect(cards()).toHaveLength(2));
    press(cardOf(COPY_ID), 'Wersje');
    expect(versions).toEqual(['open map']);
    press(cardOf(OTHER_ID), 'Wersje');
    expect(document.querySelector('dialog.editor-versions[open] .editor-versions__hint')?.textContent).toBe(
      words.versions.nameInEditor,
    );
    library.dispose();
  });

  it('moves a map into the bin with „Przywróć” in a toast, keeps the keyboard on a card, and brings it back', async () => {
    const { library, store } = await twoMaps();
    library.show();
    await settled(() => expect(cards()).toHaveLength(2));
    press(cardOf(OTHER_ID), 'Usuń');
    await settled(() => expect(cards()).toHaveLength(1));
    const toast = document.querySelector('.editor-library .editor-toast');
    expect(toast?.textContent).toContain(`jest w koszu. Kosz trzyma mapy ${BIN_KEEPS_DAYS} dni.`);
    expect(document.activeElement?.closest('.editor-card')).not.toBeNull();
    expect((await store.list()).find((record) => record.mapId === OTHER_ID)?.editor?.binnedAt).toBe(NOW);
    press(toast ?? undefined, 'Przywróć');
    await settled(() => expect(cards()).toHaveLength(2));
    // The toast's button left with the toast: the keyboard is on the map brought back.
    await settled(() => expect(cardOf(OTHER_ID)?.contains(document.activeElement)).toBe(true));
    expect((await store.list()).every((record) => record.editor?.binnedAt === null)).toBe(true);
  });

  it('on the desktop sends a map to the system trash after asking, offers its folder and hides an empty bin', async () => {
    let shown = 0;
    const { library, store } = await twoMaps(() => ({
      mapsFolder: {
        show: async () => void shown++,
        scan: async () => NO_MAPS_FOLDER,
        unpack: async () => 'changed',
      },
    }));
    library.show();
    await settled(() => expect(cards()).toHaveLength(2));
    expect(document.querySelector('.editor-library__bin')?.hasAttribute('hidden')).toBe(true);
    press(document.querySelector('.editor-library__actions') ?? undefined, 'Otwórz folder map');
    expect(shown).toBe(1);
    press(cardOf(OTHER_ID), 'Usuń');
    const question = [...document.querySelectorAll('dialog')].at(-1);
    expect(question?.textContent).toContain('Mapa trafi do kosza.');
    press(question, 'Usuń');
    await settled(() => expect(cards()).toHaveLength(1));
    expect((await store.list()).map((record) => record.mapId)).toEqual([COPY_ID]);
    expect(document.querySelector('.editor-library .editor-toast')?.textContent).toContain(
      'w koszu systemowym',
    );
  });

  it('on the desktop keeps a map the system trash refuses in the bin, with a way back', async () => {
    const { library, store } = await twoMaps((store) => ({
      mapsFolder: {
        show: async () => undefined,
        scan: async () => NO_MAPS_FOLDER,
        unpack: async () => 'changed',
      },
      store: () => ({
        ...store,
        remove: async () => {
          throw new MapNotTrashedError();
        },
      }),
    }));
    library.show();
    await vi.waitFor(() => expect(cards()).toHaveLength(2));
    press(cardOf(OTHER_ID), 'Usuń');
    press([...document.querySelectorAll('dialog')].at(-1), 'Usuń');
    await vi.waitFor(() => expect(cards()).toHaveLength(1));
    expect((await store.list()).find((record) => record.mapId === OTHER_ID)?.editor?.binnedAt).toBe(NOW);
    const toast = document.querySelector('.editor-library .editor-toast');
    expect(toast?.textContent).toContain(`jest w koszu. Kosz trzyma mapy ${BIN_KEEPS_DAYS} dni.`);
    const binToggle = document.querySelector<HTMLButtonElement>('.editor-library__bin');
    expect(binToggle?.hasAttribute('hidden')).toBe(false);
    expect(binToggle?.textContent).toBe('Kosz (1)');
    press(toast ?? undefined, 'Przywróć');
    await vi.waitFor(() => expect(cards()).toHaveLength(2));
    expect((await store.list()).find((record) => record.mapId === OTHER_ID)?.editor?.binnedAt).toBeNull();
  });

  it('offers „Edytuj” for a map played from a zip, which unpacks and opens it, and „Zagraj”, which plays it in place, and lists the folder entries it cannot use', async () => {
    const unpacked: string[] = [];
    let answer: 'unpacked' | 'changed' = 'changed';
    const folder: MapsFolderListing = {
      zips: new Map([[OTHER_ID, 'od kolegi.zip']]),
      problems: [
        { name: 'Zepsuta', reason: 'json', file: 'x.texts.json', line: 4, column: 5 },
        { name: 'Jezioro.zip', reason: 'sameMap', sameAs: 'Jezioro', comparison: 'older' },
      ],
    };
    const inPlace: string[] = [];
    const { library, opened, played } = await twoMaps(() => ({
      mapsFolder: {
        show: async () => undefined,
        scan: async () => folder,
        unpack: async (mapId) => {
          unpacked.push(mapId);
          return answer;
        },
      },
      playInPlace: (mapId) => inPlace.push(mapId),
    }));
    library.show();
    await settled(() => expect(cards()).toHaveLength(4));
    const zip = cardOf(OTHER_ID);
    expect(zip?.textContent).toContain('Plik ZIP „od kolegi.zip” w folderze map.');
    expect([...(zip?.querySelectorAll('button') ?? [])].map((node) => node.textContent)).toEqual([
      'Edytuj',
      'Zagraj',
    ]);
    const entries = cards().filter((card) => card.dataset.entry !== undefined);
    expect(entries.map((card) => card.querySelector('.editor-card__problem')?.textContent)).toEqual([
      'Błąd w pliku x.texts.json, wiersz 4, kolumna 5.',
      'Ta sama mapa co „Jezioro”, której używa gra. Ta kopia jest starsza.',
    ]);
    // „Zagraj” plays the map where the zip lies: no editor, no unpack.
    press(zip, 'Zagraj');
    expect(inPlace).toEqual([OTHER_ID]);
    expect(played).toEqual([]);
    expect(unpacked).toEqual([]);
    press(zip, 'Edytuj');
    await settled(() => expect(document.querySelector('.editor-library .editor-toast')).not.toBeNull());
    expect(opened).toEqual([]);
    answer = 'unpacked';
    press(cardOf(OTHER_ID), 'Edytuj');
    await settled(() => expect(opened).toEqual([OTHER_ID]));
    expect(unpacked).toEqual([OTHER_ID, OTHER_ID]);
  });

  it('empties the bin only after asking, and lets a map go once its time there ran out', async () => {
    const { library, store } = await twoMaps();
    const [, other] = await store.list();
    if (other?.editor === undefined) throw new Error('the second map is missing');
    await store.update(
      { ...other, revision: storeRevision(), editor: { ...other.editor, binnedAt: NOW - DAY } },
      new Map(),
      other.revision,
    );
    library.show();
    await settled(() => expect(cards()).toHaveLength(1));
    press(document.querySelector('.editor-library__bar') ?? undefined, 'Kosz (1)');
    expect(cards()).toHaveLength(1);
    press(document.querySelector('.editor-library__binhead') ?? undefined, 'Opróżnij kosz');
    const question = [...document.querySelectorAll('dialog')].at(-1);
    expect(question?.textContent).toContain('1 mapa zniknie na zawsze. Tego nie da się cofnąć.');
    press(question, 'Anuluj');
    expect(await store.list()).toHaveLength(2);
    press(document.querySelector('.editor-library__binhead') ?? undefined, 'Opróżnij kosz');
    press([...document.querySelectorAll('dialog')].at(-1), 'Usuń na zawsze');
    await settled(async () => expect(await store.list()).toHaveLength(1));
    // The question's button and the bin's are gone: the keyboard stays in the library.
    await settled(() => expect(document.activeElement?.closest('dialog.editor-library')).not.toBeNull());
    library.close();

    // A map binned longer ago than the bin keeps leaves when the library opens.
    const [kept] = await store.list();
    if (kept?.editor === undefined) throw new Error('the open map is missing');
    await store.update(
      {
        ...kept,
        revision: storeRevision(),
        editor: { ...kept.editor, binnedAt: NOW - BIN_KEEPS_DAYS * DAY },
      },
      new Map(),
      kept.revision,
    );
    library.show();
    // Closed on the bin, the library opens again on the maps.
    expect(document.querySelector('.editor-library__bin')?.getAttribute('aria-pressed')).toBe('false');
    await settled(async () => expect(await store.list()).toEqual([]));
  });

  it('names a copy as a save names one, and copies the map as the list shows it', async () => {
    const asked: { mapId: string; revision: string; title: unknown }[] = [];
    const { library, store } = await twoMaps(() => ({
      worker: {
        load: async () => ({ map: null, missing: [] }),
        async copy(mapId, revision, copy) {
          asked.push({ mapId, revision, title: copy.title });
          return { copied: true, mapId: COPY_OF_COPY };
        },
        exportZip: async () => ({ kind: 'failed' }),
        exportKeptZip: async () => ({ kind: 'failed' }),
        importZip: async () => ({ kind: 'refused', failure: { kind: 'failed', message: 'none' } }),
        importConverted: async () => ({ imported: false, failure: { kind: 'failed', message: 'none' } }),
        restoreVersion: async () => ({ restored: false, failure: { kind: 'failed', message: 'none' } }),
        dispose: () => undefined,
      },
      copyStamp: () => ({ id: COPY_OF_COPY, made: SAVED, pack: PACK }),
      // The game lists the map and two copies of it already.
      takenTitles: async () => [{ pol: 'Dolina' }, { pol: 'Dolina (kopia)' }, { pol: 'Dolina (kopia 2)' }],
    }));
    library.show();
    await settled(() => expect(cards()).toHaveLength(2));
    press(cardOf(OTHER_ID), 'Powiel');
    await settled(() =>
      expect(document.querySelector('.editor-library .editor-toast')?.textContent).toBe(
        'Powielono mapę jako „Dolina (kopia 3)”.',
      ),
    );
    const other = (await store.list()).find((record) => record.mapId === OTHER_ID);
    expect(asked).toEqual([
      { mapId: OTHER_ID, revision: other?.revision, title: { pol: 'Dolina (kopia 3)' } },
    ]);
  });

  it('writes a map to a file from its card, the open one as the editor holds it', async () => {
    const exported: string[] = [];
    const downloads: string[] = [];
    let openMapExports = 0;
    stubObjectUrls();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    const { library } = await twoMaps((store) => ({
      // A map an earlier editor stored, whose record no step lifts: its files are saved as they are.
      store: () => ({
        ...store,
        async inventory() {
          const read = await store.inventory();
          const raw = { source: 'editor', index: { name: { pol: 'Stara' } } };
          return { ...read, unreadable: [{ mapId: 'kept', why: 'older', raw, reproducible: false }] };
        },
      }),
      worker: {
        load: async () => ({ map: null, missing: [] }),
        copy: async () => ({ copied: false, failure: { kind: 'unreadable' } }),
        exportZip: async (mapId) => {
          exported.push(mapId);
          return { kind: 'zip', zip: new Uint8Array([0x50, 0x4b]) };
        },
        exportKeptZip: async (mapId) => {
          exported.push(`kept ${mapId}`);
          return { kind: 'zip', zip: new Uint8Array([0x50, 0x4b]) };
        },
        importZip: async () => ({ kind: 'refused', failure: { kind: 'zip', refusal: 'noMap' } }),
        importConverted: async () => ({ imported: false, failure: { kind: 'failed', message: 'none' } }),
        restoreVersion: async () => ({ restored: false, failure: { kind: 'failed', message: 'none' } }),
        dispose: () => undefined,
      },
      exportOpenMap: async (toast) => {
        openMapExports += 1;
        toast('otwarta');
      },
    }));
    library.show();
    await settled(() => expect(cards()).toHaveLength(3));
    const toast = () => document.querySelector('.editor-library .editor-toast')?.textContent;
    press(cardOf(OTHER_ID), 'Zapisz do pliku');
    await settled(() => expect(toast()).toBe('Zapisano plik „Dolina.zip”.'));
    expect([exported, downloads]).toEqual([[OTHER_ID], ['Dolina.zip']]);
    press(cardOf(COPY_ID), 'Zapisz do pliku');
    await settled(() => expect(toast()).toBe('otwarta'));
    expect([openMapExports, exported]).toEqual([1, [OTHER_ID]]);
    press(cardOf('kept'), 'Zapisz do pliku');
    await settled(() => expect(toast()).toBe('Zapisano plik „Stara.zip”.'));
    expect([exported, downloads]).toEqual([
      [OTHER_ID, 'kept kept'],
      ['Dolina.zip', 'Stara.zip'],
    ]);
    vi.restoreAllMocks();
  });

  it('removes a map kept unread for good only after a question that offers to save its files first', async () => {
    const removed: string[] = [];
    const exported: string[] = [];
    stubObjectUrls();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const { library } = await twoMaps((store) => ({
      store: () => ({
        ...store,
        async inventory() {
          const read = await store.inventory();
          const raw = { source: 'original', index: { name: { pol: 'Stara' } } };
          const kept = removed.includes('kept')
            ? []
            : [{ mapId: 'kept', why: 'older' as const, raw, reproducible: false }];
          // The author's maps left an earlier build's library: only the kept one stays.
          return { ...read, maps: [], unreadable: kept };
        },
        removeKept: async (mapId) => {
          removed.push(mapId);
        },
      }),
      worker: {
        load: async () => ({ map: null, missing: [] }),
        copy: async () => ({ copied: false, failure: { kind: 'unreadable' } }),
        exportZip: async () => ({ kind: 'failed' }),
        exportKeptZip: async (mapId) => {
          exported.push(mapId);
          return { kind: 'zip', zip: new Uint8Array([0x50, 0x4b]) };
        },
        importZip: async () => ({ kind: 'refused', failure: { kind: 'failed', message: 'none' } }),
        importConverted: async () => ({ imported: false, failure: { kind: 'failed', message: 'none' } }),
        restoreVersion: async () => ({ restored: false, failure: { kind: 'failed', message: 'none' } }),
        dispose: () => undefined,
      },
    }));
    library.show();
    await settled(() => expect(cardOf('kept')).toBeDefined());
    // A library holding only a map kept unread is not empty.
    expect(cards().map((card) => card.dataset.mapId)).toEqual(['kept']);
    expect(emptyText()).toBeUndefined();
    // A map converted from an original says only what holds of any record an earlier build stored.
    expect(cardOf('kept')?.textContent).toContain(words.library.unreadable.older);
    expect(words.library.unreadable.older).not.toContain('edytor');
    const question = () => document.querySelector('dialog[open]:not(.editor-library)');
    press(cardOf('kept'), 'Usuń');
    expect(question()?.textContent).toContain('Usunąć mapę „Stara” na zawsze?');
    press(question() ?? undefined, 'Zapisz do pliku');
    await settled(() => expect(exported).toEqual(['kept']));
    expect(removed).toEqual([]);
    press(cardOf('kept'), 'Usuń');
    press(question() ?? undefined, 'Usuń na zawsze');
    await settled(() => expect(cardOf('kept')).toBeUndefined());
    expect(removed).toEqual(['kept']);
    // Only a library with neither a map nor a map kept unread says it holds none.
    expect(emptyText()).toBe(words.library.none);
    expect(document.querySelector('.editor-library .editor-toast')?.textContent).toBe(
      'Usunięto na zawsze 1 mapę.',
    );
    vi.restoreAllMocks();
  });

  it('says a map that lacked files is gone for good, once a question let it go past the bin', async () => {
    const { store, library } = await twoMaps((held) => ({
      store: () => ({
        ...held,
        inventory: async () => ({
          ...(await held.inventory()),
          missing: new Map([[OTHER_ID, ['.terrain.json' as const]]]),
        }),
      }),
    }));
    library.show();
    await settled(() => expect(cardOf(OTHER_ID)).toBeDefined());
    press(cardOf(OTHER_ID), 'Usuń');
    press(document.querySelector('dialog[open]:not(.editor-library)') ?? undefined, 'Usuń na zawsze');
    await settled(() => expect(cardOf(OTHER_ID)).toBeUndefined());
    expect((await store.list()).map((record) => record.mapId)).toEqual([COPY_ID]);
    expect(document.querySelector('.editor-library .editor-toast')?.textContent).toBe(
      'Usunięto na zawsze 1 mapę.',
    );
  });

  it('draws a card it cannot draw as a map that does not read, and the rest of the list with it', async () => {
    const { library } = await twoMaps((store) => ({
      store: () => ({
        ...store,
        async inventory() {
          const read = await store.inventory();
          const [first, ...rest] = read.maps;
          // Past what a date holds, as no record this build reads can be.
          return {
            ...read,
            maps: [...rest, ...(first === undefined ? [] : [{ ...first, installedAt: 1e300 }])],
          };
        },
      }),
    }));
    library.show();
    await settled(() => expect(cards()).toHaveLength(2));
    expect(document.querySelectorAll('.editor-library .editor-card--unreadable')).toHaveLength(1);
  });

  it('takes a file dropped beside its window, so the browser never opens it in place of the editor', async () => {
    const { library } = await twoMaps();
    library.show();
    const dialog = document.querySelector<HTMLDialogElement>('dialog.editor-library');
    const window = dialog?.querySelector('.editor-dialog__window');
    if (dialog === null || dialog === undefined || window === null || window === undefined)
      throw new Error('no library window');
    const transfer = { types: ['Files'], items: [], dropEffect: 'none' };
    const held = (type: string): Event => {
      const event = new Event(type, { cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: transfer });
      dialog.dispatchEvent(event);
      return event;
    };
    held('dragenter');
    expect(window.classList.contains('is-file-drop')).toBe(true);
    expect(held('drop').defaultPrevented).toBe(true);
    expect(window.classList.contains('is-file-drop')).toBe(false);
    library.dispose();
  });

  it('says it could not read the library rather than throw', async () => {
    const { library } = await twoMaps();
    const broken = createLibrary({
      words,
      scale: () => 1,
      openMapId: () => '',
      gameMapName: () => undefined,
      store: () => null,
      worker: {
        load: async () => ({ map: null, missing: [] }),
        copy: async () => ({ copied: false, failure: { kind: 'unreadable' } }),
        exportZip: async () => ({ kind: 'failed' }),
        exportKeptZip: async () => ({ kind: 'failed' }),
        importZip: async () => ({ kind: 'refused', failure: { kind: 'failed', message: 'none' } }),
        importConverted: async () => ({ imported: false, failure: { kind: 'failed', message: 'none' } }),
        restoreVersion: async () => ({ restored: false, failure: { kind: 'failed', message: 'none' } }),
        dispose: () => undefined,
      },
      copyStamp: () => null,
      saveOpenMap: async () => true,
      reopen: () => undefined,
      takenTitles: async () => [],
      exportOpenMap: async () => undefined,
      revision: storeRevision,
      now: () => NOW,
      kept: async () => null,
      mapsFolder: null,
      open: () => undefined,
      openMapVersions: null,
      play: () => undefined,
      playInPlace: () => undefined,
      start: { newMap: () => undefined, copyGameMap: () => undefined, campaigns: () => undefined },
      leave: () => undefined,
      closeLabel: words.library.close,
      closed: () => undefined,
    });
    library.dispose();
    broken.show();
    await settled(() =>
      expect(document.querySelector('.editor-library__grid')?.textContent).toBe(
        'Nie udało się odczytać listy map.',
      ),
    );
  });
});
