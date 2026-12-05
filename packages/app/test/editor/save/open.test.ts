import { groundRules, pictureRelief } from '@open-northland/editor/terrain';
import { MAP_DOCUMENT_SUFFIXES, type MapDocumentKind } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES, MAP_ID, openedFixture, storedFiles } from '../../../../editor/test/fixtures/map.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../../../editor/test/support/ground.js';
import type { MapSource } from '../../../src/content/map-source/index.js';
import * as sources from '../../../src/content/map-source/index.js';
import { editsMap, openingSearch, playedInPlace } from '../../../src/editor/address.js';
import {
  editorOpening,
  openBlankMap,
  openMapForEditing,
  saveStamp,
  servedMap,
  unpackedForEditing,
} from '../../../src/editor/save/open.js';
import { editorEntry, editorReturnEntry } from '../../../src/view/address/editor-address.js';
import type { DesktopZipUnpack } from '../../../src/view/platform/desktop-bridge.js';
import { COPY_ID, MADE, PACK } from './support.js';

/** Whether the library lists the served map as one the editor saved, whether the served map is a
 *  converted campaign mission, and the picture its row names. */
const library: { editor: boolean; mission: boolean; picture?: string } = { editor: false, mission: false };

/** The map source answers for the served map: spies on the imported namespace, since another file
 *  may have loaded the opening with the real source first. */
function serveMap(): void {
  vi.spyOn(sources, 'findMapSource').mockImplementation(async () =>
    library.editor
      ? ({
          editor: true,
          entry: library.picture === undefined ? {} : { picture: library.picture },
        } as MapSource)
      : null,
  );
  const serveFile = async (path: string): Promise<Response> => {
    const { documents } = storedFiles();
    const meta = JSON.parse(documents.meta ?? '{}') as Record<string, unknown>;
    const { checkedAgainst: _pack, ...unchecked } = meta;
    const mission = {
      ...unchecked,
      identity: { revision: 1 },
      origin: { kind: 'original' },
      listing: { types: ['campaign'], campaignMission: { campaign: 1, mission: 2 } },
    };
    const served: { readonly [Kind in MapDocumentKind]?: string | undefined } = {
      ...documents,
      meta: JSON.stringify({ ...(library.mission ? mission : meta), subMaps: [] }),
    };
    const kind = (Object.keys(MAP_DOCUMENT_SUFFIXES) as MapDocumentKind[]).find(
      (candidate) => path === `/maps/${MAP_ID}${MAP_DOCUMENT_SUFFIXES[candidate]}`,
    );
    const body = kind === undefined ? undefined : served[kind];
    return body === undefined ? new Response(null, { status: 404 }) : new Response(body);
  };
  vi.spyOn(sources, 'servedMap').mockImplementation(async () => ({
    fetch: serveFile,
    editorDocument: false,
    rules: null,
  }));
}

const COPY = { id: COPY_ID, made: MADE, pack: PACK };

describe('opening a map for editing', () => {
  beforeEach(serveMap);
  afterEach(() => {
    vi.restoreAllMocks();
    library.editor = false;
    library.mission = false;
    delete library.picture;
  });

  it("opens a map the editor did not save as a copy under a new id, never as the game's own", async () => {
    const opened = await openMapForEditing(MAP_ID, CONTENT_NAMES, () => COPY);
    if (opened.model === null) throw new Error(opened.why);
    expect([opened.stored, opened.copyOf]).toEqual([false, 'map']);
    expect(opened.model.meta.header.map).toBe(COPY_ID);
    const { revision } = openedFixture().map.meta.identity;
    expect(opened.model.meta.origin).toEqual({ kind: 'editor', copyOf: { map: MAP_ID, revision } });
    expect(opened.model.main.script.header.map).toBe(COPY_ID);
  });

  it('tells a copy of a campaign mission', async () => {
    library.mission = true;
    const opened = await openMapForEditing(MAP_ID, CONTENT_NAMES, () => COPY);
    if (opened.model === null) throw new Error(opened.why);
    expect(opened.copyOf).toBe('mission');
  });

  it('opens a map the editor saved as it is stored', async () => {
    library.editor = true;
    const opened = await openMapForEditing(MAP_ID, CONTENT_NAMES, () => null);
    if (opened.model === null) throw new Error(opened.why);
    expect(opened.stored).toBe(true);
    expect(opened.model.meta.header.map).toBe(MAP_ID);
  });

  it('owes the terrain preview of a stored map whose row names no picture', async () => {
    library.editor = true;
    const owed = async () => {
      const opened = await openMapForEditing(MAP_ID, CONTENT_NAMES, () => null);
      if (opened.model === null) throw new Error(opened.why);
      return opened.previewMissing;
    };
    expect(await owed()).toBe(true);
    library.picture = 'a1b2c3d4e5f60718';
    expect(await owed()).toBeUndefined();
  });

  it('reads a map the editor saved through the reader it is given, and any other map itself', async () => {
    const read: string[] = [];
    const loadSaved = async (mapId: string) => {
      read.push(mapId);
      return servedMap(mapId, CONTENT_NAMES);
    };
    library.editor = true;
    expect((await openMapForEditing(MAP_ID, CONTENT_NAMES, () => null, loadSaved)).model).not.toBeNull();
    library.editor = false;
    expect((await openMapForEditing(MAP_ID, CONTENT_NAMES, () => COPY, loadSaved)).model).not.toBeNull();
    expect(read).toEqual([MAP_ID]);
  });

  it('opens no copy in a build that cannot stamp one, and says a missing map is missing', async () => {
    expect(await openMapForEditing(MAP_ID, CONTENT_NAMES, () => null)).toEqual({
      model: null,
      why: 'unstamped',
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await openMapForEditing('nowhere', CONTENT_NAMES, () => COPY)).toEqual({
      model: null,
      why: 'missing',
      missing: [],
    });
    vi.restoreAllMocks();
  });

  it('stamps a save with the release and the instant to the second', () => {
    expect(saveStamp(Date.UTC(2026, 10, 25, 16, 0, 7, 345))).toEqual({
      release: 'dev',
      at: '2026-11-25T16:00:07Z',
    });
  });
});

describe('a map the desktop serves from a zip, on its way into the editor', () => {
  /** A maps folder that serves the maps of `zips` from a zip until `unpack` turns one into a folder,
   *  or ends as `ending` says. */
  const foldersOf = (zips: readonly string[], ending: DesktopZipUnpack | Error = 'unpacked') => {
    const zipped = new Set(zips);
    const unpacked = new Set<string>();
    return {
      unpacked,
      scan: async () => ({
        zips: new Map([...zipped].map((mapId) => [mapId, `${mapId}.zip`])),
        problems: [],
      }),
      unpack: async (mapId: string): Promise<DesktopZipUnpack> => {
        if (ending instanceof Error) throw ending;
        if (ending === 'unpacked' && zipped.delete(mapId)) unpacked.add(mapId);
        return ending;
      },
    };
  };

  it('is unpacked into a folder of its own first, and any other map opens as it lies', async () => {
    const folder = foldersOf([MAP_ID]);
    expect(await unpackedForEditing(COPY_ID, folder)).toBe('ready');
    expect(folder.unpacked).toEqual(new Set());
    expect(await unpackedForEditing(MAP_ID, folder)).toBe('ready');
    expect(folder.unpacked).toEqual(new Set([MAP_ID]));
    expect(await unpackedForEditing(MAP_ID, null)).toBe('ready');
  });

  it('does not open while its zip stays where it lay, and says why', async () => {
    expect(await unpackedForEditing(MAP_ID, foldersOf([MAP_ID], 'full'))).toBe('full');
    expect(await unpackedForEditing(MAP_ID, foldersOf([MAP_ID], 'changed'))).toBe('changed');
    expect(await unpackedForEditing(MAP_ID, foldersOf([MAP_ID], new Error('busy')))).toBe('failed');
  });

  it('is unpacked only by an address that edits it; one that plays it or comes back from its match opens the library', async () => {
    const folder = foldersOf([MAP_ID]);
    const opening = (search: string) => editorOpening(MAP_ID, editsMap(new URLSearchParams(search)), folder);
    expect(await opening(openingSearch(MAP_ID, true, new URLSearchParams()))).toBe('library');
    expect(await opening(editorReturnEntry(playedInPlace(MAP_ID)))).toBe('library');
    expect(folder.unpacked).toEqual(new Set());
    expect(await opening(editorEntry(MAP_ID))).toBe('ready');
    expect(folder.unpacked).toEqual(new Set([MAP_ID]));
    expect(await editorOpening(COPY_ID, false, folder)).toBe('ready');
  });
});

describe('opening a blank map', () => {
  const RELIEF_SEED = 1;
  const rules = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
  const stamp = () => ({ id: COPY_ID, made: MADE, pack: PACK });

  it('opens a new map of one ground no store holds, titled in the editor’s language', () => {
    const opened = openBlankMap(
      { kind: 'skirmish', size: { width: 60, height: 70 }, ground: 'mud 2x2', title: { pol: 'Pusta mapa' } },
      rules,
      'pol',
      RELIEF_SEED,
      stamp,
    );
    const terrain = opened?.model.main.terrain;
    expect([opened?.stored, terrain?.width, terrain?.height, terrain?.names.materials]).toEqual([
      false,
      60,
      70,
      ['mud 2x2'],
    ]);
    const model = opened?.model;
    expect([model?.meta.header.map, model?.meta.title, model?.editor.map, model?.editor.kind]).toEqual([
      COPY_ID,
      { pol: 'Pusta mapa' },
      COPY_ID,
      'skirmish',
    ]);
    expect(opened?.copyOf).toBe('new');
  });

  it('raises a picture’s map into its relief and leaves a map of one ground flat', () => {
    const size = { width: 60, height: 60 };
    const cells = size.width * size.height;
    const picture = {
      size,
      names: ['mud 2x2', 'water shallow'],
      cells: Uint8Array.from({ length: cells }, (_, at) => (at < cells / 2 ? 0 : 1)),
    };
    const request = { kind: 'skirmish', size, ground: 'mud 2x2', title: { pol: 'x' } } as const;
    const raised = openBlankMap({ ...request, picture }, rules, 'pol', RELIEF_SEED, stamp);
    expect(raised?.model.main.terrain.lanes.elevation).toEqual(pictureRelief(picture, RELIEF_SEED));
    const flat = openBlankMap(request, rules, 'pol', RELIEF_SEED, stamp);
    expect(new Set(flat?.model.main.terrain.lanes.elevation)).toEqual(new Set([0]));
  });

  it('opens none in a build that cannot stamp one', () => {
    expect(
      openBlankMap(
        { kind: 'scenario', size: { width: 60, height: 60 }, ground: 'mud 2x2', title: { pol: 'x' } },
        rules,
        'pol',
        RELIEF_SEED,
        () => null,
      ),
    ).toBeNull();
  });
});
