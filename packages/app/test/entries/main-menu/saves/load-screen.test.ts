// @vitest-environment jsdom
import { exportSaveGame, type SaveGame, serializeSaveGame } from '@open-northland/sim';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as mapsIndex from '../../../../src/content/map/maps-index.js';
import { loadScreen } from '../../../../src/entries/main-menu/saves/load-screen.js';
import { runDemoWorld } from '../../../../src/game/world/index.js';
import { messages } from '../../../../src/i18n/index.js';
import * as storeBrowser from '../../../../src/view/runtime/save-load/store-browser.js';
import * as worldNames from '../../../../src/view/runtime/save-load/world-names.js';

/** The rules fingerprint the forest map is listed with, and one it had before an edit. */
const LISTED_RULES = 'b0'.repeat(32);
const EARLIER_RULES = 'b1'.repeat(32);

// jsdom lays nothing out, so it has no scrolling to do.
const scrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  vi.spyOn(mapsIndex, 'loadMapList').mockResolvedValue([
    { id: 'forest', fingerprint: LISTED_RULES, minimap: false },
  ]);
});
afterEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function forestSave(): SaveGame {
  return exportSaveGame(runDemoWorld(7, 2), {
    mapId: 'forest',
    mapRulesFingerprint: LISTED_RULES,
    entry: '?map=forest',
  });
}

/** Load `save` from the screen's one slot: the status it shows and whether it handed the save on. */
async function loadSlot(save: SaveGame): Promise<{ readonly status: string; readonly launched: boolean }> {
  // A plain JSON save loads as a gzipped one does; jsdom's Blob cannot stream into a compressor.
  const bytes = new TextEncoder().encode(serializeSaveGame(save));
  vi.spyOn(storeBrowser, 'browserSaveStore').mockReturnValue({
    list: async () => [
      {
        id: 'old',
        name: 'old',
        mapId: 'forest',
        worldTitle: null,
        tick: 0,
        entry: null,
        savedAt: 1,
        seed: 1,
        thumbnail: null,
      },
    ],
    read: async () => bytes,
    write: async () => undefined,
    remove: async () => undefined,
  });
  vi.spyOn(worldNames, 'worldNameIndex').mockResolvedValue(() => null);
  const launch = vi.fn();
  const screen = loadScreen(() => undefined, launch);
  document.body.append(screen.element);
  const load = [...screen.element.querySelectorAll('button')].find(
    (button) => button.textContent === messages().saveList.load,
  );
  await vi.waitFor(() => expect(load?.disabled).toBe(false));
  load?.click();
  const status = screen.element.querySelector('.on-saves__status');
  // The flow shows the loading line while it reads the save, then its outcome.
  await vi.waitFor(() => expect(['', messages().saveList.loading]).not.toContain(status?.textContent));
  const shown = { status: status?.textContent ?? '', launched: launch.mock.calls.length > 0 };
  screen.dispose?.();
  return shown;
}

it('refuses a save of another content version before handing it to its entry', async () => {
  const save = forestSave();
  const older = { ...save, header: { ...save.header, irVersion: save.header.irVersion - 1 } };
  expect(await loadSlot(older)).toEqual({ status: messages().hud.loadErrors.wrongContent, launched: false });
});

it('refuses a save taken before its map changed, saying so', async () => {
  const save = forestSave();
  const earlier = { ...save, header: { ...save.header, mapRulesFingerprint: EARLIER_RULES } };
  expect(await loadSlot(earlier)).toEqual({ status: messages().hud.loadErrors.mapChanged, launched: false });
});
