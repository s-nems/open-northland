import { existsSync } from 'node:fs';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { prepareLocalImport } from '@open-northland/content/local-import/convert';
import type { LocalMapInput } from '@open-northland/content/local-import/input';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { loadMapScript, loadTerrainMap } from '@open-northland/content/map/loader';
import { mapFilePath } from '@open-northland/content/map-source/files';
import { MAX_INSTALLED_MAP_BYTES } from '@open-northland/content/map-source/installed';
import { openMapModel } from '@open-northland/editor/model';
import { landscapeKinds } from '@open-northland/editor/objects';
import { groundRules } from '@open-northland/editor/terrain';
import type { MapFileSuffix } from '@open-northland/map-format';
import { loweringRowsOf } from '@open-northland/map-format';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadOriginal } from '../../../../editor-ui/src/map-file/original.js';
import { loadMapDocuments } from '../../../../editor-ui/src/save/documents.js';
import { createMapSaver } from '../../../../editor-ui/src/save/saver.js';
import { playerChoices } from '../../../../editor-ui/src/units/choices.js';
import { libraryClientOver } from '../../../../editor-ui/test/library/support.js';
import { directLink, storeRevision, watchedStorage } from '../../../../editor-ui/test/save/support.js';
import { plaintextMap, terrainMapDat } from '../../../../map-import/test/support/maps.js';
import { testOpus } from '../../../../map-import/test/support/opus.js';
import {
  conversionViewUnderTest,
  groundViewUnderTest,
  hasRealIr,
  loadContentUnderTest,
  mapsDir,
  rawIrUnderTest,
  servedContentFile,
  transitionRecordsUnderTest,
} from '../helpers.js';
import {
  JOURNEY_TICKS,
  journeyDifferences,
  journeyWorld,
  makeJourneyEdits,
  modelWorld,
  worldFacts,
} from './editor-journey.js';

/**
 * The editor journey from disk: a content map's ground, heights and landscape in the old
 * game's folder form, written in code from its generated terrain beside a small authored roster,
 * goes in through the original-format entrance as an author's folder does, takes the journey's
 * edits, is saved over what the entrance stored and read back holding exactly those edits, and its
 * saved documents build the world the editor's documents build, which runs. The converter's own
 * byte-level checks are the pipeline's.
 */

/** The smallest map whose ground goes in from disk through the original-format entrance. */
const FROM_DISK_MAPS: readonly string[] = ['demo_mainmenu_10'];
/** Converting, editing, saving and building a map on a contended machine. */
const FROM_DISK_TIMEOUT_MS = 120_000;
const SAVED = { release: 'dev', at: '2026-11-27T12:00:00Z' };
const PACK = 'ab'.repeat(32);

/** A fetch of the files the library holds of map `mapId`. */
const libraryFetch =
  (mapId: string, files: ReadonlyMap<MapFileSuffix, Uint8Array>) =>
  async (path: string): Promise<Response> => {
    const suffix = [...files.keys()].find((each) => mapFilePath(mapId, each) === path);
    const bytes = suffix === undefined ? undefined : files.get(suffix);
    return bytes === undefined ? new Response(null, { status: 404 }) : new Response(new Uint8Array(bytes));
  };

/** `files` as the folder an author picks. */
const folder = (name: string, files: Record<string, string | Uint8Array>): LocalMapInput => ({
  kind: 'folder',
  name,
  files: Object.entries(files).map(([path, data]) => ({
    path,
    file: new Blob([typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)]),
  })),
});

describe.runIf(hasRealIr() && existsSync(mapsDir()))('the journey of a map from disk', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(FROM_DISK_MAPS)(
    '%s: goes in from its folder, holds exactly its edits once saved, and plays',
    async (mapId) => {
      const ir = rawIrUnderTest() as ContentIr;
      const names = mapContentNamesOf(ir);
      if (names === null) throw new Error('the IR under test has no ground rows');
      const { real, merge } = await loadContentUnderTest();
      const lowering = loweringRowsOf(ir);
      const view = conversionViewUnderTest();
      const served = await loadMapDocuments(mapId, names, servedContentFile, false);
      if (served.map === null) throw new Error(`${mapId} does not open`);
      const logicTypes = new Map(view.patterns.map(({ editName, logicType }) => [editName, logicType]));
      const { 'map.dat': _authored, ...roster } = plaintextMap(mapId);
      const files = {
        ...roster,
        'map.dat': terrainMapDat(served.map.main.terrain, (pattern) => {
          const logicType = logicTypes.get(pattern);
          if (logicType === undefined)
            throw new Error(`${mapId} names the pattern ${pattern}, which the content lacks`);
          return logicType;
        }),
      };

      // The entrance stores the folder's map as a new map of the library.
      const library = watchedStorage(MAX_INSTALLED_MAP_BYTES);
      const client = libraryClientOver(library.open, lowering, names);
      const loaded = await loadOriginal(
        folder(mapId, files),
        {
          convert: (input, options) =>
            prepareLocalImport(input, { view, opus: testOpus, installedAt: 1, ...options }),
          choose: async () => [0],
          store: (converted, copy, taken) => client.importConverted(converted, copy, taken),
          copyStamp: () => ({ id: crypto.randomUUID(), made: SAVED, pack: PACK }),
          takenTitles: async () => [],
          saving: () => undefined,
        },
        {},
      );
      if (loaded.kind !== 'one') throw new Error(`${mapId} from its folder ended as ${loaded.kind}`);
      const stored = loaded.map.mapId;
      const read = async () => {
        const fetchFile = libraryFetch(stored, (await library.storage.readMap(stored)).files);
        return { fetchFile, load: await loadMapDocuments(stored, names, fetchFile, true) };
      };

      // Opened from the library, edited and saved over what the entrance stored.
      const before = (await read()).load;
      const opened = (await read()).load;
      if (before.map === null || opened.map === null) throw new Error(`the stored ${mapId} does not open`);
      const source = served.map.main.terrain;
      const { terrain: converted } = before.map.main;
      expect([
        converted.width,
        converted.height,
        Buffer.from(converted.elevation).equals(Buffer.from(source.elevation)),
      ]).toEqual([source.width, source.height, true]);
      const model = openMapModel(opened.map, opened.assets);
      const { isHeadquarters } = playerChoices(real, {
        content: (_kind, id) => id,
        stance: (stance) => stance,
      });
      // The saver counts the model's changes from the map as it opened.
      const saver = createMapSaver({
        model,
        stored: true,
        content: lowering,
        names,
        connect: () => directLink(library.open),
        desktopPort: () => null,
        stamp: () => SAVED,
        revision: storeRevision,
        copyTitle: async () => null,
      });
      const edits = makeJourneyEdits(model, {
        rules: groundRules(groundViewUnderTest(), transitionRecordsUnderTest()),
        kinds: landscapeKinds(merge.content),
        isHeadquarters,
      });
      expect(await saver.save()).toMatchObject({ saved: true, mapId: stored });
      const after = await read();
      if (after.load.map === null) throw new Error(`the saved ${mapId} does not open`);
      expect(journeyDifferences(before.map, after.load.map, edits)).toEqual([]);

      // The game's own way to the saved documents builds the world the editor's documents build.
      const [terrain, lowered] = await Promise.all([
        loadTerrainMap(stored, after.fetchFile),
        loadMapScript(stored, ir, after.fetchFile),
      ]);
      if (terrain === null || lowered === null) throw new Error(`the saved ${mapId} does not load`);
      const played = { ir, content: merge.content };
      const sim = journeyWorld(terrain, lowered, played);
      expect(worldFacts(sim)).toEqual(worldFacts(modelWorld(model, played)));
      sim.run(JOURNEY_TICKS);
      expect(sim.checkInvariants()).toEqual([]);
    },
    FROM_DISK_TIMEOUT_MS,
  );
});
