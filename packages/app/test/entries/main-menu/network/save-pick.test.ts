// @vitest-environment jsdom

import type { SaveSlotInfo } from '@open-northland/client-shell/runtime/save-load/store';
import * as storeBrowser from '@open-northland/client-shell/runtime/save-load/store-browser';
import type { MapSource } from '@open-northland/content/map-source/index';
import * as mapSources from '@open-northland/content/map-source/index';
import { MAP_TYPE, type MapsIndexEntry } from '@open-northland/data';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { roomSavePick } from '../../../../src/entries/main-menu/network/save-pick.js';
import * as worldNames from '../../../../src/view/runtime/save-load/world-names.js';

function source(id: string, mapType: number): MapSource {
  const entry: MapsIndexEntry = {
    id,
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    mapTypes: [mapType],
    players: [
      {
        player: 0,
        type: 'human',
        tribeId: 1,
        colorId: 0,
        claimable: true,
        hidden: false,
        aiAllowed: true,
        noneAllowed: false,
        hasComputerControl: true,
      },
    ],
  };
  return { entry, stale: false, fetch: () => Promise.reject(new Error('No map files in this test')) };
}

beforeEach(() => {
  // A spy, not `vi.mock`: another file in the worker may have loaded the module first.
  vi.spyOn(mapSources, 'playableMapSources').mockResolvedValue([
    source('arena', MAP_TYPE.MULTI_PLAYER_FREE),
    source('valley', MAP_TYPE.SINGLE_PLAYER_FREE),
  ]);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function slot(name: string, savedAt: number, mapId = 'arena'): SaveSlotInfo {
  return {
    id: name,
    name,
    mapId,
    worldTitle: null,
    tick: 0,
    entry: null,
    savedAt,
    seed: savedAt,
    thumbnail: null,
  };
}

function storeOf(initial: readonly SaveSlotInfo[]): void {
  let stored = [...initial];
  vi.spyOn(storeBrowser, 'browserSaveStore').mockReturnValue({
    list: async () => stored,
    read: async () => null,
    write: async () => undefined,
    remove: async (id) => {
      stored = stored.filter((listed) => listed.id !== id);
    },
  });
  vi.spyOn(worldNames, 'worldNameIndex').mockResolvedValue(() => null);
}

it('offers a room only the saves on maps it can be made on, matching map ids without case', async () => {
  storeOf([slot('with friends', 3), slot('campaign', 2, 'valley'), slot('alone', 1, 'Arena')]);
  const onChoose = vi.fn();
  const sources = document.createElement('div');
  const pick = roomSavePick({ sources, onChoose, onBack: () => undefined });
  document.body.append(pick.element);
  const names = () => [...pick.element.querySelectorAll('.on-saves__name')].map((name) => name.textContent);
  await vi.waitFor(() => expect(names()).toEqual(['with friends', 'alone']));
  // The newest is selected, so the room can go on from it at once.
  pick.element.querySelector<HTMLButtonElement>('.on-button--primary')?.click();
  expect(onChoose).toHaveBeenCalledExactlyOnceWith({ kind: 'slot', id: 'with friends' });
  pick.dispose();
});
