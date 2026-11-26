import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type MapScript, mapLobbySlots, PLACEMENT_STRIDE, type TerrainEntities } from '@open-northland/data';
import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import { terrainMapToScene } from '@open-northland/render';
import { describe, expect, it, vi } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import {
  lowerMapScript,
  lowerMapTerrain,
  mapContentNamesOf,
  mapGroundTable,
} from '../../../src/content/map/loader.js';
import { createGroundScene } from '../../../src/entries/editor/view/ground.js';
import { createDrawnLandscape } from '../../../src/entries/editor/view/landscape.js';
import { loadMapModel } from '../../../src/entries/editor/view/scene.js';
import { createEditorWorldBuilder } from '../../../src/entries/editor/view/world/rebuild.js';
import { buildMapWorldFromInputs } from '../../../src/entries/map/world-inputs.js';
import { mapSession } from '../../../src/game/match/session-url.js';
import { hasRealIr, loadContentUnderTest, mapsDir, rawIrUnderTest, servedTerrain } from '../helpers.js';
import { realLoweredScript } from '../real-map-world.js';

/**
 * The editor's view of a served map against the game's: the scene lanes, the landscape objects and the
 * world the view draws from the map's model equal what a match draws from the same documents, at the
 * start and after an edit of the model.
 */

vi.mock('../../../src/content/map-source/index.js', async (original) => ({
  ...(await original<typeof import('../../../src/content/map-source/index.js')>()),
  mapFetch: async () => async (path: string) => {
    const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
    return existsSync(file) ? new Response(readFileSync(file, 'utf8')) : new Response(null, { status: 404 });
  },
}));

/** A campaign map with the longest script, a multiplayer map, a map with add-ons, the map with the
 *  most cells and the map with the most units and objects. */
const SAMPLE_MAPS = [
  'walhalla',
  'magiczny_las',
  'specjalna_forteca_ragnarok',
  'lowcypustyni2',
  'wielka_kolonizacja_iii_1_0',
];
/** Building each sample's worlds; a hang guard sized for a contended machine. */
const SAMPLE_TIMEOUT_MS = 600_000;
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
/** The side of the square of cells the synthetic stroke edits. */
const STROKE_CELLS = 11;

interface Sample {
  readonly ir: ContentIr;
  readonly model: MapModel;
  readonly script: MapScript | null;
  readonly entities: TerrainEntities | null;
}

async function openSample(mapId: string): Promise<Sample> {
  const ir = rawIrUnderTest() as ContentIr;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the IR under test has no ground rows');
  const model = await loadMapModel(mapId, names);
  if (model === null) throw new Error(`${mapId} does not open in the editor`);
  const lowered = lowerMapScript(model.main.script, ir, { strings: model.main.strings, meta: model.meta });
  return { ir, model, script: lowered.script, entities: lowered.entities };
}

/** The entities and node facts of the match an observer starts on the documents the game loads. */
async function matchStart(mapId: string, ir: ContentIr) {
  const lowered = realLoweredScript(mapId);
  const script = lowered?.script ?? null;
  const { merge } = await loadContentUnderTest();
  const { sim, extras } = buildMapWorldFromInputs({
    map: servedTerrain(mapId),
    ir,
    script,
    entities: lowered?.entities ?? null,
    content: merge.content,
    session: mapSession(
      new URLSearchParams({ player: 'observer', seed: '1' }),
      script === null ? [] : mapLobbySlots(script),
    ),
    missions: false,
    save: null,
  });
  const statics = new Set<number>(extras.harvestablePlacements.map(([entity]) => entity));
  return {
    entities: sim.snapshot().entities.filter((entity) => !statics.has(entity.id)),
    facts: sim.nodeFacts()?.facts,
  };
}

/** The lanes the renderer draws, as plain arrays. */
function drawnLanes(scene: ReturnType<typeof terrainMapToScene>) {
  return {
    patterns: scene.ground?.patterns,
    a: scene.ground?.a,
    b: scene.ground?.b,
    records: scene.transitions?.types,
    a1: scene.transitions?.a1,
    b1: scene.transitions?.b1,
    a2: scene.transitions?.a2,
    b2: scene.transitions?.b2,
    elevation: scene.elevation,
    brightness: scene.brightness,
  };
}

describe.skipIf(!hasRealIr())("the editor's view of a served map", () => {
  it.each(SAMPLE_MAPS)(
    '%s: draws the ground, the objects and the world a match draws',
    async (mapId) => {
      const { ir, model, script, entities } = await openSample(mapId);
      const terrain = model.main.terrain;
      const game = servedTerrain(mapId);

      const ground = createGroundScene(terrain, mapGroundTable(ir));
      expect(drawnLanes(ground.drawn)).toEqual(drawnLanes(terrainMapToScene(game)));

      const landscape = createDrawnLandscape(
        terrain,
        { addMapObjects: () => {}, removeMapObject: () => {}, moveMapObjects: () => {} },
        async () => ({ sprites: [], byPlacement: new Map() }),
      );
      const objects = await landscape.load();
      const named = ({ types, placements, levels }: typeof objects) =>
        Array.from({ length: placements.length / PLACEMENT_STRIDE }, (_, ordinal) => [
          placements[ordinal * PLACEMENT_STRIDE],
          placements[ordinal * PLACEMENT_STRIDE + 1],
          types[placements[ordinal * PLACEMENT_STRIDE + 2] ?? -1],
          levels?.[ordinal],
        ]);
      expect(named(objects)).toEqual(named(game.objects));

      const { merge } = await loadContentUnderTest();
      const build = createEditorWorldBuilder({ ir, content: merge.content });
      const world = build({ terrain: { kind: 'whole', terrain }, script, entities });
      const match = await matchStart(mapId, ir);
      expect(world.snapshot.entities).toEqual(match.entities);
      expect(world.hexes.facts).toEqual(match.facts);
    },
    SAMPLE_TIMEOUT_MS,
  );

  it.each(SAMPLE_MAPS)(
    '%s: follows a stroke and a unit edit as a fresh build of the edited documents draws them',
    async (mapId) => {
      const { ir, model } = await openSample(mapId);
      const terrain = model.main.terrain;
      const { merge } = await loadContentUnderTest();
      const content = { ir, content: merge.content };
      const lowered = () =>
        lowerMapScript(model.main.script, ir, { strings: model.main.strings, meta: model.meta });
      const build = createEditorWorldBuilder(content);
      build({ terrain: { kind: 'whole', terrain }, ...lowered() });

      // A unit edit: the first unit leaves the map. The world is built on the terrain kept.
      const { units } = model.main.script;
      expect(units.length).toBeGreaterThan(1);
      model.setDocument(null, 'script', { ...model.main.script, units: units.slice(1) }, ['units']);
      const onKept = build({ terrain: null, ...lowered() });
      const fresh = createEditorWorldBuilder(content)({ terrain: { kind: 'whole', terrain }, ...lowered() });
      expect(onKept).toEqual(fresh);

      // A stroke: a hill of STROKE_CELLS x STROKE_CELLS cells at the map's middle, painted with the
      // pattern of the map's first cell.
      const ground = createGroundScene(terrain, mapGroundTable(ir));
      model.listen((change) => {
        if (change.kind === 'cells') ground.write(change.lane, change.box);
      });
      const column0 = Math.floor((terrain.width - STROKE_CELLS) / 2);
      const row0 = Math.floor((terrain.height - STROKE_CELLS) / 2);
      const edit = model.editTerrain(null);
      for (let row = row0; row < row0 + STROKE_CELLS; row++) {
        for (let column = column0; column < column0 + STROKE_CELLS; column++) {
          const cell = row * terrain.width + column;
          edit.set('elevation', cell, ((terrain.lanes.elevation[cell] ?? 0) + 60) % 256);
          edit.set('groundA', cell, terrain.lanes.groundA[0] ?? 0);
          edit.set('groundB', cell, terrain.lanes.groundA[0] ?? 0);
        }
      }
      edit.finish(STEP);
      const whole = terrainMapToScene(lowerMapTerrain(decodedTerrainOf(terrain), ir));
      expect(drawnLanes(ground.drawn)).toEqual(drawnLanes(whole));
    },
    SAMPLE_TIMEOUT_MS,
  );
});
