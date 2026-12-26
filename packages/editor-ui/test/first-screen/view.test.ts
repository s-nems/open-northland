// @vitest-environment jsdom
import type { ContentIr } from '@open-northland/content/ir/rows';
import { createInstalledMapStore } from '@open-northland/content/map-source/store';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type FirstScreenDeps, showFirstScreen } from '../../src/first-screen/view.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { moveToBin } from '../../src/library/bin.js';
import { libraryClientOver } from '../library/support.js';
import { copiedModel, directLink, saverOf, storeRevision, watchedStorage } from '../save/support.js';

const NOW = Date.parse('2026-11-27T10:00:00Z');
/** Content of the ground of no material alone, so the cards draw no picture. */
const CONTENT: ContentIr = {
  gfxPatterns: [{ id: 0, editName: 'border', editGroups: ['misc'], logicType: 0 }],
};

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** A library and the first screen over it. */
async function firstScreen() {
  const words = await loadEditorMessages('eng');
  const { storage, open } = watchedStorage();
  const store = createInstalledMapStore(storage, { budget: null });
  const nothing = (): void => undefined;
  const deps: FirstScreenDeps = {
    words,
    ir: CONTENT,
    dialogs: () => ({ newMap: nothing, gameMaps: nothing, rows: async () => null }),
    library: {
      store: () => store,
      gameMapName: () => undefined,
      worker: libraryClientOver(open),
      copyStamp: () => null,
      takenTitles: async () => [],
      revision: storeRevision,
      now: () => NOW,
      kept: async () => true,
      mapsFolder: null,
    },
    open: nothing,
    playInPlace: nothing,
    create: nothing,
    leave: nothing,
  };
  return {
    store,
    save: () => saverOf(copiedModel(), false, () => directLink(open)).save(),
    /** Opens the screen and waits until it offers „Moje mapy” or not, with `dialogs` open on the page. */
    async shows(offered: boolean, dialogs: number): Promise<void> {
      const read = vi.spyOn(store, 'inventory');
      const screen = showFirstScreen(document.createElement('canvas'), deps);
      const button = document.querySelector<HTMLButtonElement>('.editor-first__foot button');
      await vi.waitFor(() => {
        expect(read).toHaveBeenCalled();
        expect([button?.hidden, document.querySelectorAll('dialog').length]).toEqual([!offered, dialogs]);
      });
      screen.dispose();
      read.mockRestore();
    },
  };
}

it('leads to the bin though every map of the author lies there, and opens the library only over maps', async () => {
  const { store, save, shows } = await firstScreen();
  await shows(false, 0);
  await save();
  await shows(true, 1);
  const [record] = await store.list();
  if (record === undefined) throw new Error('the map was not stored');
  expect(await moveToBin(store, record, storeRevision(), NOW)).toBe('done');
  await shows(true, 0);
});

it('leaves the library closed under a dialog the author opened before the store answered', async () => {
  const { save, shows } = await firstScreen();
  await save();
  document.body.append(document.createElement('dialog'));
  await shows(true, 1);
});
