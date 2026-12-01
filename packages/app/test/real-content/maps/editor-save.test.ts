import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAP_TYPE, type MapsIndexEntry, mapLobbySlots } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import {
  decodeTerrain,
  encodeTerrain,
  MAP_DOCUMENT_SUFFIXES,
  mapRulesFingerprint,
  ScriptDocument,
  type SubMapId,
  subMapDocumentSuffix,
} from '@open-northland/data/map-format';
import { decodedTerrainOf, type MapModel, scopeOf } from '@open-northland/editor/model';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import {
  loadMapMeta,
  loadMapScript,
  loadMapTexts,
  loadTerrainMap,
  lowerMapScript,
  lowerMapTerrain,
  mapContentNamesOf,
} from '../../../src/content/map/loader.js';
import { mapFilePath } from '../../../src/content/map-source/files.js';
import { MAX_INSTALLED_MAP_BYTES } from '../../../src/content/map-source/installed.js';
import { createMapSourceRegistry } from '../../../src/content/map-source/sources.js';
import { loweringRowsOf } from '../../../src/entries/editor/save/lowering-rows.js';
import { openMapForEditing } from '../../../src/entries/editor/save/open.js';
import { createMapSaver } from '../../../src/entries/editor/save/saver.js';
import { buildMapWorldFromInputs } from '../../../src/entries/map/world-inputs.js';
import { mapSession } from '../../../src/game/match/session-url.js';
import { directLink, storeRevision, watchedStorage } from '../../entries/editor/save/support.js';
import { contentDir, hasRealIr, loadContentUnderTest, mapsDir, rawIrUnderTest } from '../helpers.js';

/**
 * What the editor saves is what the game plays: a served map opened as a copy and saved into the web
 * library, then edited in its terrain, a rule, a text and a sub-map's terrain and saved again, which
 * writes those documents alone, loads back through the game's own map source as a fresh lowering of
 * the edited documents does.
 */

vi.mock('../../../src/content/map-source/index.js', async (original) => {
  const served = async (path: string) => {
    const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
    return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
  };
  return {
    ...(await original<typeof import('../../../src/content/map-source/index.js')>()),
    // No served map is one the editor saved.
    findMapSource: async () => null,
    mapFetch: async () => served,
    // A shipped map's store holds no editor's document.
    servedMap: async () => ({ fetch: served, editorDocument: false, rules: null }),
  };
});

/** A multiplayer map with a picture, a campaign mission with a long script, briefing files and three
 *  sub-maps, and a mission with one sub-map. */
const SAMPLE_MAPS = ['magiczny_las', 'wonder-campaign_03_03', 'saga-campaign_04_05'];
const SAMPLE_TIMEOUT_MS = 600_000;
/** The revision an import gives every shipped map, which a copy names as the one it was made from. */
const IMPORTED_REVISION = 1;
const COPY = {
  id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
  made: { release: 'dev', at: '2026-11-25T16:00:00Z' },
  pack: 'ab'.repeat(32),
};
const SAVED = { release: 'dev', at: '2026-11-25T17:30:00Z' };
const STROKE = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
const RAISED_TO = 200;
const NEW_TEXT = 'Tekst zmieniony w edytorze';

/** Raises the middle cell of sub-map `subMap`; answers the cell. */
function raiseSubMap(model: MapModel, subMap: SubMapId): number {
  const { terrain } = scopeOf(model, subMap);
  const cell = Math.floor(terrain.height / 2) * terrain.width + Math.floor(terrain.width / 2);
  const edit = model.editTerrain(subMap);
  edit.set('elevation', cell, RAISED_TO);
  edit.finish(STROKE);
  return cell;
}

/** The three edits: a raised cell in the middle of the map, the first rule that has an action
 *  without its last one, and the first text in Polish. */
function editMap(model: MapModel): { cell: number; rule: string; actions: number; text: string } {
  const { terrain, script, texts } = model.main;
  const cell = Math.floor(terrain.height / 2) * terrain.width + Math.floor(terrain.width / 2);
  const edit = model.editTerrain(null);
  edit.set('elevation', cell, RAISED_TO);
  edit.finish(STROKE);
  const target = script.folders.flatMap((folder) => folder.rules).find((rule) => rule.actions.length > 1);
  if (target === undefined) throw new Error('the map has no rule with two actions');
  const folders = script.folders.map((folder) => ({
    ...folder,
    rules: folder.rules.map((rule) =>
      rule.id === target.id ? { ...rule, actions: rule.actions.slice(0, -1) } : rule,
    ),
  }));
  model.setDocument(null, 'script', { ...script, folders }, ['rules']);
  const [text] = Object.keys(texts.texts);
  if (text === undefined) throw new Error('the map has no text');
  model.setDocument(
    null,
    'texts',
    { ...texts, texts: { ...texts.texts, [text]: { ...texts.texts[text], pol: NEW_TEXT } } },
    ['texts'],
  );
  return { cell, rule: target.id, actions: target.actions.length - 1, text };
}

describe.skipIf(!hasRealIr())('a map saved from the editor', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(SAMPLE_MAPS)(
    '%s: is listed by the game and plays as its edited documents lower',
    async (mapId) => {
      const ir = rawIrUnderTest() as ContentIr;
      const names = mapContentNamesOf(ir);
      if (names === null) throw new Error('the IR under test has no ground rows');
      const opened = await openMapForEditing(mapId, names, () => COPY);
      if (opened.model === null) throw new Error(`${mapId} does not open in the editor: ${opened.why}`);
      const { model } = opened;
      const library = watchedStorage(MAX_INSTALLED_MAP_BYTES);
      const { store } = library.open();
      const saver = createMapSaver({
        model,
        stored: opened.stored,
        content: loweringRowsOf(ir),
        names,
        connect: () => directLink(library.open),
        desktopPort: () => null,
        stamp: () => SAVED,
        revision: storeRevision,
        copyTitle: async () => null,
      });
      expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY.id });

      const edited = editMap(model);
      const [subMap] = model.meta.subMaps.map(({ id }) => id);
      const subCell = subMap === undefined ? null : raiseSubMap(model, subMap);
      expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY.id });
      expect(library.commits).toHaveLength(2);
      expect([...(library.commits[1] ?? [])].sort()).toEqual(
        [
          '.terrain.json',
          '.meta.json',
          '.script.json',
          '.texts.json',
          ...(subMap === undefined ? [] : [subMapDocumentSuffix(subMap, 'terrain')]),
        ].sort(),
      );

      // The game's own way to a map: the shipped index joined with the library, then its loaders.
      const shipped = JSON.parse(
        readFileSync(resolve(contentDir(), 'maps-index.json'), 'utf8'),
      ) as MapsIndexEntry[];
      const registry = createMapSourceRegistry({
        shipped: async () => shipped,
        store: () => store,
        running: { build: null, pack: null, irVersion: IR_VERSION },
      });
      const source = await registry.find(COPY.id);
      expect(source).toMatchObject({ editor: true, stale: false, local: { entryId: COPY.id } });
      // The save found nothing the game refuses the edited map for, so it lists as playable.
      expect((await store.list()).find((item) => item.mapId === COPY.id)?.editor?.check.refused).toEqual([]);
      expect(source?.refused).toBeUndefined();
      expect((await registry.find(mapId))?.editor).toBeUndefined();
      const fetchFile = await registry.fetchFor(COPY.id);
      const [terrain, lowered, texts, meta] = await Promise.all([
        loadTerrainMap(COPY.id, fetchFile),
        loadMapScript(COPY.id, ir, fetchFile),
        loadMapTexts(COPY.id, fetchFile),
        loadMapMeta(COPY.id, fetchFile),
      ]);
      if (terrain === null || lowered === null) throw new Error('the saved map does not load');

      // The three edits are in what the game loaded, written by the second save.
      expect(terrain.elevation[edited.cell]).toBe(RAISED_TO);
      expect(texts?.texts[edited.text]?.pol).toBe(NEW_TEXT);
      expect(meta?.origin).toEqual({ kind: 'editor', copyOf: { map: mapId, revision: IMPORTED_REVISION } });
      expect(meta?.identity.revision).toBe(2);
      const storedScript = ScriptDocument.parse(
        await (await fetchFile(mapFilePath(COPY.id, MAP_DOCUMENT_SUFFIXES.script))).json(),
      );
      const rule = storedScript.folders
        .flatMap((folder) => folder.rules)
        .find(({ id }) => id === edited.rule);
      expect(rule?.actions).toHaveLength(edited.actions);
      const fresh = lowerMapScript(model.main.script, ir, { texts: model.main.texts, meta: model.meta });
      expect(lowered).toEqual(fresh);
      // The model's terrain as its document holds it: an untinted map stores no tint lane.
      const document = decodeTerrain(encodeTerrain(decodedTerrainOf(model.main.terrain)));
      const played = lowerMapTerrain(terrain, ir);
      expect(played).toEqual(lowerMapTerrain(document, ir));

      // The list shows it among the player's own maps, seated as the game seats it, never as a mission.
      const row = source?.entry;
      expect(row?.players).toEqual(mapLobbySlots(lowered.script));
      expect(row?.campaign).toBeUndefined();
      expect(row?.mapTypes).toContain(MAP_TYPE.USER_SINGLE_PLAYER_FREE);
      expect(row?.fingerprint).toBe((await store.list())[0]?.fingerprint);

      const { merge } = await loadContentUnderTest();
      const world = (script: typeof lowered, map: typeof played) =>
        buildMapWorldFromInputs({
          map,
          ir,
          script: script.script,
          entities: script.entities,
          content: merge.content,
          session: mapSession(
            new URLSearchParams({ player: 'observer', seed: '1' }),
            mapLobbySlots(script.script),
          ),
          missions: true,
          save: null,
        }).sim;
      // The whole map's rules name the row: the main map's and each sub-map's, as the game hashes them.
      const rules = (scope: MapModel['main']) => ({
        terrain: decodeTerrain(encodeTerrain(decodedTerrainOf(scope.terrain))),
        script: scope.script,
      });
      expect(row?.fingerprint).toBe(
        mapRulesFingerprint(
          rules(model.main),
          model.meta.subMaps.map(({ id }) => ({ id, ...rules(scopeOf(model, id)) })),
        ),
      );
      expect(row?.joined).toBeUndefined();
      expect(meta?.subMaps).toEqual(model.meta.subMaps);

      // A sub-map of the copy loads as the game loads one, with its edit in it.
      if (subMap !== undefined && subCell !== null) {
        const [subTerrain, subLowered] = await Promise.all([
          loadTerrainMap(COPY.id, fetchFile, subMap),
          loadMapScript(COPY.id, ir, fetchFile, subMap),
        ]);
        if (subTerrain === null || subLowered === null) throw new Error('the saved sub-map does not load');
        expect(subTerrain.elevation[subCell]).toBe(RAISED_TO);
        const scope = scopeOf(model, subMap);
        const subFresh = lowerMapScript(scope.script, ir, { texts: scope.texts, meta: model.meta });
        expect(subLowered).toEqual(subFresh);
        expect(lowerMapTerrain(subTerrain, ir)).toEqual(lowerMapTerrain(rules(scope).terrain, ir));
      }

      const saved = world(lowered, played);
      const expected = world(fresh, lowerMapTerrain(document, ir));
      expect(saved.hashState()).toBe(expected.hashState());
      expect(saved.nodeFacts()?.facts).toEqual(expected.nodeFacts()?.facts);
    },
    SAMPLE_TIMEOUT_MS,
  );
});
