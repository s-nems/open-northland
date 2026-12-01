import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DecodedTerrain, MapDocuments } from '@open-northland/data/map-format';
import { copyAsEditorMap } from '@open-northland/editor/io';
import { openMapModel } from '@open-northland/editor/model';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { mapContentNamesOf } from '../../../src/content/map/loader.js';
import { MAX_INSTALLED_MAP_BYTES } from '../../../src/content/map-source/installed.js';
import { loweringRowsOf } from '../../../src/entries/editor/save/lowering-rows.js';
import { servedMap } from '../../../src/entries/editor/save/open.js';
import { createMapSaver } from '../../../src/entries/editor/save/saver.js';
import { contents, libraryClientOver } from '../../entries/editor/library/support.js';
import { directLink, storeRevision, watchedStorage } from '../../entries/editor/save/support.js';
import { hasRealIr, mapsDir, rawIrUnderTest } from '../helpers.js';

/**
 * A map moves between machines in its zip as the library holds it: a map saved into one library,
 * written to a zip and read into an empty one comes in as a new map whose documents equal the
 * stored ones but for its identity and whose files are byte for byte the same, a small map, a
 * campaign map with its sub-maps, pictures and recordings, and a map of the largest size the editor
 * makes.
 */

vi.mock('../../../src/content/map-source/index.js', async (original) => {
  const served = async (path: string) => {
    const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
    return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
  };
  return {
    ...(await original<typeof import('../../../src/content/map-source/index.js')>()),
    findMapSource: async () => null,
    mapFetch: async () => served,
    // A shipped map's store holds no editor's document.
    servedMap: async () => ({ fetch: served, editorDocument: false, rules: null }),
  };
});

const SMALL = 'magiczny_las';
const CAMPAIGN = 'wonder-campaign_03_03';
/** The largest side the editor makes a map at. */
const LARGEST_SIDE = 1000;
const ROUND_TRIP_TIMEOUT_MS = 600_000;
const COPY = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  made: { release: 'dev', at: '2026-11-25T16:00:00Z' },
  pack: 'ab'.repeat(32),
};
const SAVED = { release: 'dev', at: '2026-11-25T17:30:00Z' };

/** `source`'s cell lanes repeated over a `width` x `height` map, with no object, road or exception. */
function tiled(source: DecodedTerrain, width: number, height: number): DecodedTerrain {
  const cells = <Lane extends Uint8Array | Uint16Array | Uint32Array>(lane: Lane): Lane => {
    const out = new (lane.constructor as new (length: number) => Lane)(width * height);
    for (let row = 0; row < height; row++)
      for (let col = 0; col < width; col++)
        out[row * width + col] = lane[(row % source.height) * source.width + (col % source.width)] ?? 0;
    return out;
  };
  const none = <Lane extends Uint8Array | Uint16Array | Uint32Array>(lane: Lane): Lane =>
    new (lane.constructor as new (length: number) => Lane)(0);
  const { materials, ground, transitions, objects } = source;
  return {
    ...source,
    width,
    height,
    materials: { ...materials, cells: cells(materials.cells) },
    ground: { ...ground, a: cells(ground.a), b: cells(ground.b) },
    transitions: {
      ...transitions,
      layers: [
        { a: cells(transitions.layers[0].a), b: cells(transitions.layers[0].b) },
        { a: cells(transitions.layers[1].a), b: cells(transitions.layers[1].b) },
      ],
    },
    elevation: cells(source.elevation),
    ...(source.tints === undefined ? {} : { tints: cells(source.tints) }),
    shade: { cells: new Uint32Array(0), values: none(source.shade.values) },
    roughness: { nodes: new Uint32Array(0), values: none(source.roughness.values) },
    roads: { nodes: new Uint32Array(0) },
    objects: {
      ...objects,
      nodes: new Uint32Array(0),
      types: none(objects.types),
      levels: none(objects.levels),
      owners: { nodes: new Uint32Array(0), seats: none(objects.owners.seats) },
    },
    picks: { transitions: new Uint32Array(0) },
  };
}

describe.skipIf(!hasRealIr())('a map in its zip', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [SMALL, false],
    [CAMPAIGN, false],
    [SMALL, true],
  ] as const)(
    '%s (largest size: %s) reads into an empty library with its documents and files',
    async (mapId, largest) => {
      const ir = rawIrUnderTest() as ContentIr;
      const names = mapContentNamesOf(ir);
      if (names === null) throw new Error('the IR under test has no ground rows');
      const content = loweringRowsOf(ir);
      const served = await servedMap(mapId, names);
      if (served.map === null) throw new Error(`${mapId} does not open`);
      const map: MapDocuments = largest
        ? {
            ...served.map,
            main: { ...served.map.main, terrain: tiled(served.map.main.terrain, LARGEST_SIDE, LARGEST_SIDE) },
          }
        : served.map;
      const model = openMapModel(copyAsEditorMap(map, COPY), served.assets);
      const from = watchedStorage(MAX_INSTALLED_MAP_BYTES);
      const saver = createMapSaver({
        model,
        stored: false,
        content,
        names,
        connect: () => directLink(from.open),
        desktopPort: () => null,
        stamp: () => SAVED,
        revision: storeRevision,
        copyTitle: async () => null,
      });
      expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY.id });
      const written = await libraryClientOver(from.open, content, names).exportZip(COPY.id);
      if (written.kind !== 'zip') throw new Error('the saved map was not written to a zip');
      const { zip } = written;
      const source = await from.storage.readMap(COPY.id);
      const terrain = JSON.parse(new TextDecoder().decode(source.files.get('.terrain.json')));
      expect(terrain.width).toBe(largest ? LARGEST_SIDE : served.map.main.terrain.width);
      if (mapId === CAMPAIGN) {
        expect([...source.files.keys()].some((suffix) => suffix.startsWith('.sub-'))).toBe(true);
        expect([...source.files.keys()].some((suffix) => suffix.startsWith('.asset-'))).toBe(true);
      }

      vi.stubGlobal('indexedDB', new IDBFactory());
      const into = watchedStorage(MAX_INSTALLED_MAP_BYTES);
      const imported = crypto.randomUUID();
      const outcome = await libraryClientOver(into.open, content, names).importZip(
        new Blob([zip]),
        { ...COPY, id: imported },
        [],
      );
      expect(outcome).toMatchObject({ imported: true, map: { mapId: imported, renamed: false } });
      expect(contents((await into.storage.readMap(imported)).files)).toEqual(contents(source.files));
    },
    ROUND_TRIP_TIMEOUT_MS,
  );
});
