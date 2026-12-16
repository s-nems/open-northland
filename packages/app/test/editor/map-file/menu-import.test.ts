// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as irLoad from '../../../src/content/ir/load.js';
import type { LocalMapInput } from '../../../src/content/local-import/input.js';
import * as names from '../../../src/content/map/content-names.js';
import * as library from '../../../src/editor/library/client.js';
import type { HeldMap } from '../../../src/editor/library/protocol.js';
import { loadOwnMapFromMenu } from '../../../src/editor/map-file/menu-import.js';
import * as ownMap from '../../../src/editor/map-file/own-map.js';
import * as opened from '../../../src/editor/save/open.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { currentLocale } from '../../../src/i18n/index.js';
import { PACK, SAVED } from '../save/support.js';

const picked = (bytes: readonly number[]): LocalMapInput => ({
  kind: 'archive',
  name: 'mapa.zip',
  file: new Blob([new Uint8Array(bytes)]),
});
const ZIP = [0x50, 0x4b, 3, 4];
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
  it('loads no content for a file that is no zip', async () => {
    expect(await load([0x52, 0x61, 0x72, 0x21])).toEqual({ kind: 'noMap' });
    expect(irLoad.loadIr).not.toHaveBeenCalled();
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
