// @vitest-environment jsdom

import * as irLoad from '@open-northland/content/ir/load';
import type { LocalMapInput } from '@open-northland/content/local-import/input';
import * as names from '@open-northland/content/map/content-names';
import { currentLocale } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../src/i18n/index.js';
import * as library from '../../src/library/client.js';
import type { HeldMap } from '../../src/library/protocol.js';
import { loadOwnMapFromMenu } from '../../src/map-file/menu-import.js';
import * as ownMap from '../../src/map-file/own-map.js';
import * as opened from '../../src/save/open.js';
import { PACK, SAVED } from '../save/support.js';

const picked = (bytes: readonly number[]): LocalMapInput => ({
  kind: 'archive',
  name: 'mapa.zip',
  file: new Blob([new Uint8Array(bytes)]),
});
const ZIP = [0x50, 0x4b, 3, 4];
const RAR = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00];
const COPY = { id: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d', made: SAVED, pack: PACK };
const load = (bytes: readonly number[]) =>
  loadOwnMapFromMenu(picked(bytes), {
    scale: () => 1,
    signal: new AbortController().signal,
    saving: () => undefined,
    ended: () => false,
  });

const dispose = vi.fn();
beforeEach(() => {
  vi.spyOn(opened, 'copyStamp').mockReturnValue(COPY);
  vi.spyOn(irLoad, 'loadIr').mockResolvedValue({} as Awaited<ReturnType<typeof irLoad.loadIr>>);
  vi.spyOn(names, 'mapContentNamesOf').mockReturnValue({} as ReturnType<typeof names.mapContentNamesOf>);
  vi.spyOn(library, 'createLibraryClient').mockReturnValue({ dispose } as unknown as library.LibraryClient);
});
afterEach(() => {
  dispose.mockClear();
  vi.restoreAllMocks();
});

describe('a map in the map format read from the menu', () => {
  it('loads content for a zip or a RAR alone', async () => {
    expect(await load([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])).toEqual({ kind: 'noMap' });
    expect(irLoad.loadIr).not.toHaveBeenCalled();
    vi.spyOn(ownMap, 'loadOwnMap').mockResolvedValue({ kind: 'cancelled' });
    expect(await load(RAR)).toEqual({ kind: 'cancelled' });
  });

  it('says a map held unchanged is here already, and lets the worker go', async () => {
    const held = {
      mapId: 'own',
      title: { eng: 'Valley', pol: 'Dolina' },
      comparison: { verdict: 'identical' },
    } as unknown as HeldMap;
    vi.spyOn(ownMap, 'loadOwnMap').mockResolvedValue({ kind: 'openHeld', held });
    const result = await load(ZIP);
    expect(result).toMatchObject({
      kind: 'held',
      mapId: 'own',
      text: expect.stringMatching(/Valley|Dolina/),
    });
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('refuses in a build without a data pack or content to read against', async () => {
    const { refusal } = (await loadEditorMessages(currentLocale())).mapFile;
    vi.spyOn(irLoad, 'loadIr').mockResolvedValueOnce(null);
    expect(await load(ZIP)).toEqual({ kind: 'refused', reason: refusal.failed });
    vi.spyOn(opened, 'copyStamp').mockReturnValue(null);
    expect(await load(ZIP)).toEqual({ kind: 'refused', reason: refusal.noDataPack });
  });
});
