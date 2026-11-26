import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  HALF_CELLS_PER_CELL,
  type MapScript,
  mapLobbySlots,
  PLACEMENT_STRIDE,
  type TerrainEntities,
} from '@open-northland/data';
import { transitionRef } from '@open-northland/data/map-format';
import { createHistory } from '@open-northland/editor/history';
import { decodedTerrainOf, type MapModel, NO_OBJECT } from '@open-northland/editor/model';
import { type LandscapeKind, landscapeKinds, placeLandscapeObject } from '@open-northland/editor/objects';
import { type BrushTool, beginBrushStroke, brushFootprint } from '@open-northland/editor/terrain';
import {
  type MapObjectSprite,
  makeBrightnessField,
  makeElevationField,
  terrainMapToScene,
} from '@open-northland/render';
import { describe, expect, it, vi } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import {
  lowerMapScript,
  lowerMapTerrain,
  mapContentNamesOf,
  mapGroundTable,
} from '../../../src/content/map/loader.js';
import { mapObjectLoader, walkFootprintReach } from '../../../src/content/object-gfx/objects.js';
import { bindModelToView } from '../../../src/entries/editor/view/bridge.js';
import { createGroundScene } from '../../../src/entries/editor/view/ground.js';
import { createDrawnLandscape, type LandscapeSurface } from '../../../src/entries/editor/view/landscape.js';
import { groundRulesOf, loadMapModel } from '../../../src/entries/editor/view/scene.js';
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

/** Every atlas loads as one that holds a frame of each bob, so the objects are placed without art. */
vi.mock('../../../src/content/ir/load.js', async (original) => {
  const frame = { x: 0, y: 0, width: 4, height: 4, offsetX: 0, offsetY: 0 };
  const atlas = { width: 4, height: 4, frames: { get: () => frame } };
  return {
    ...(await original<typeof import('../../../src/content/ir/load.js')>()),
    loadLayer: async () => ({ source: {}, atlas }),
  };
});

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
const PLACE = { name: { key: 'test', params: {} }, stage: 'objects' } as const;
/** The side of the square of cells the synthetic stroke edits. */
const STROKE_CELLS = 11;
/** The brush every tool paints with, and how far apart the tools' strokes lie, in cells. */
const BRUSH = { size: 7, shape: 'circle' } as const;
const BRUSH_STROKES_APART = 5;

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
  const { model } = await loadMapModel(mapId, names);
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

/**
 * The lanes the renderer draws with every index resolved through the scene's own dictionary, so two
 * scenes compare by what they draw whatever order their dictionaries grew in.
 */
function drawnLanes(scene: ReturnType<typeof terrainMapToScene>) {
  const patterns = scene.ground?.patterns ?? [];
  const records = scene.transitions?.types ?? [];
  const pattern = (lane: ArrayLike<number> | undefined) => Array.from(lane ?? [], (at) => patterns[at]);
  const overlay = (lane: ArrayLike<number> | undefined) =>
    Array.from(lane ?? [], (value) => {
      const ref = transitionRef(value);
      return ref === undefined ? null : `${records[ref.record]} ${ref.pair}`;
    });
  return {
    a: pattern(scene.ground?.a),
    b: pattern(scene.ground?.b),
    a1: overlay(scene.transitions?.a1),
    b1: overlay(scene.transitions?.b1),
    a2: overlay(scene.transitions?.a2),
    b2: overlay(scene.transitions?.b2),
    elevation: scene.elevation,
    brightness: scene.brightness,
  };
}

/** A layer that holds the sprites the landscape put on it. */
function layerOf(sprites: Set<MapObjectSprite>): LandscapeSurface {
  return {
    addMapObjects: (objects) => {
      for (const object of objects) sprites.add(object);
    },
    removeMapObject: (object) => void sprites.delete(object),
    moveMapObjects: (moves) => {
      for (const [from, to] of moves) if (sprites.delete(from)) sprites.add(to);
    },
  };
}

/** Where each sprite stands and how the ground lifts and shades it and what it rests as, in map order. */
function placed(sprites: ReadonlySet<MapObjectSprite>) {
  return [...sprites]
    .map((sprite) => [
      sprite.y,
      sprite.x,
      sprite.frames.length,
      sprite.lift ?? 0,
      sprite.brightness ?? null,
      sprite.once?.rest?.lift ?? 0,
      sprite.once?.rest?.brightness ?? null,
    ])
    .sort((a, b) => Number(a[0]) - Number(b[0]) || Number(a[1]) - Number(b[1]));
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
        0,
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
    '%s: follows a unit edit, a stroke, its undo and redo, the brushes, an object edit and placements as the edited map loads',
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

      // A stroke through the bridge: a hill of STROKE_CELLS x STROKE_CELLS cells at the map's middle,
      // painted with the pattern of the map's first cell.
      const ground = createGroundScene(terrain, mapGroundTable(ir));
      const { width, height } = terrain;
      const fields = [
        makeElevationField(ground.drawn.elevation, width, height),
        makeBrightnessField(ground.drawn.brightness, width, height),
      ] as const;
      const drawn = new Set<MapObjectSprite>();
      const landscape = createDrawnLandscape(
        terrain,
        layerOf(drawn),
        mapObjectLoader(ir, ...fields),
        walkFootprintReach(ir),
      );
      await landscape.load();
      const bridge = bindModelToView({
        model,
        renderer: { updateTerrainRegion: () => {}, finishTerrainEdit: () => {} },
        ground,
        landscape,
        waves: { groundChanged: () => {}, objectsChanged: () => {} },
        colours: null,
        world: { request: () => {}, idle: () => Promise.resolve() },
        drawn: { tintsChanged: () => {} },
        onWorldStale: () => {},
        onGroundDrawn: () => {},
        onGroundSettled: () => {},
      });
      /** The lanes and the objects the view holds against a lowering and a load of the map as it stands. */
      const expectAsLoaded = async (): Promise<void> => {
        await bridge.idle();
        const whole = terrainMapToScene(lowerMapTerrain(decodedTerrainOf(terrain), ir));
        expect(drawnLanes(ground.drawn)).toEqual(drawnLanes(whole));
        const loaded = new Set<MapObjectSprite>();
        await createDrawnLandscape(terrain, layerOf(loaded), mapObjectLoader(ir, ...fields), 0).load();
        expect(placed(drawn)).toEqual(placed(loaded));
      };

      const column0 = Math.floor((width - STROKE_CELLS) / 2);
      const row0 = Math.floor((height - STROKE_CELLS) / 2);
      const edit = model.editTerrain(null);
      for (let row = row0; row < row0 + STROKE_CELLS; row++) {
        for (let column = column0; column < column0 + STROKE_CELLS; column++) {
          const cell = row * width + column;
          edit.set('elevation', cell, ((terrain.lanes.elevation[cell] ?? 0) + 60) % 256);
          edit.set('groundA', cell, terrain.lanes.groundA[0] ?? 0);
          edit.set('groundB', cell, terrain.lanes.groundA[0] ?? 0);
        }
      }
      const stroke = edit.finish(STEP);
      await expectAsLoaded();
      stroke?.revert();
      await expectAsLoaded();
      stroke?.apply();
      await expectAsLoaded();

      // A stroke of each brush beside the hill, overlapping its neighbours: two stamps a row apart.
      const rules = groundRulesOf(ir);
      const painted = rules.materials.filter((material) => material.tool === 'ground');
      const tools: readonly BrushTool[] = [
        { kind: 'ground', material: painted[0]?.name ?? '' },
        {
          kind: 'water',
          material: rules.materials.find((material) => material.tool === 'water')?.name ?? '',
        },
        { kind: 'raise', strength: 3 },
        { kind: 'ground', material: painted[painted.length - 1]?.name ?? '' },
        { kind: 'lower', strength: 2 },
        { kind: 'smooth', strength: 2 },
        { kind: 'level', height: 90 },
      ];
      const history = createHistory();
      const footprint = brushFootprint(BRUSH, width, height);
      const options = { protectHandPicked: false };
      const strokeOf = (tool: BrushTool, column: number): void => {
        const brush = beginBrushStroke(model, history, rules, tool, options, STEP.name);
        brush.stamp(footprint.stamp(column, row0));
        brush.stamp(footprint.stamp(column, row0 + 1));
        brush.end();
      };
      for (const [at, tool] of tools.entries())
        strokeOf(tool, Math.min(width - 1, column0 + at * BRUSH_STROKES_APART));
      await expectAsLoaded();
      // A ground new to the map painted and undone, then another new ground in its place: the scene
      // keeps the names the undo took from the map, so its dictionary and the map's part ways.
      const unseen = painted.filter(
        (material) =>
          !terrain.names.patterns.includes(rules.patternAt(rules.rankOf(material.name), column0, row0)),
      );
      expect(unseen.length).toBeGreaterThan(1);
      strokeOf({ kind: 'ground', material: unseen[0]?.name ?? '' }, column0);
      history.undo();
      strokeOf({ kind: 'ground', material: unseen[1]?.name ?? '' }, column0);
      const loadedPatterns = terrainMapToScene(lowerMapTerrain(decodedTerrainOf(terrain), ir)).ground
        ?.patterns;
      expect(ground.drawn.ground.patterns.slice(0, loadedPatterns?.length)).not.toEqual(loadedPatterns);
      await expectAsLoaded();
      while (history.undo() !== null);
      await expectAsLoaded();

      // An object edit: the map's first object leaves its node and stands on the first free one.
      const { objectType, objectLevel } = terrain.lanes;
      const from = objectType.findIndex((type) => type !== NO_OBJECT);
      const to = objectType.indexOf(NO_OBJECT);
      const moved = model.editTerrain(null);
      moved.set('objectType', to, objectType[from] ?? 0);
      moved.set('objectLevel', to, objectLevel[from] ?? 0);
      moved.set('objectType', from, NO_OBJECT);
      moved.finish(STEP);
      await expectAsLoaded();

      // Placements through the Objects stage's command, each one undo step: a tree of a kind the map
      // holds none of, and a wall of seat 0, each on the first node from the map's middle it takes.
      const placements = createHistory();
      const kinds = [...landscapeKinds(merge.content).values()];
      const absent = (kind: LandscapeKind) => !terrain.names.objects.includes(kind.name);
      const tree = kinds.find((kind) => kind.category === 'trees' && absent(kind));
      const wall = kinds.find((kind) => kind.ownable);
      if (tree === undefined || wall === undefined) throw new Error('the content has no tree or wall');
      const nodeWidth = width * HALF_CELLS_PER_CELL;
      const place = (kind: LandscapeKind, owner: number | null): void => {
        const middle = Math.floor(objectType.length / 2);
        for (let node = middle; node < objectType.length; node++) {
          const at = { hx: node % nodeWidth, hy: Math.floor(node / nodeWidth), level: kind.highest, owner };
          const refused = placeLandscapeObject(model, placements, null, mapGroundTable(ir), kind, at, PLACE);
          if (refused === null) return;
        }
        throw new Error(`no node past the middle of ${mapId} takes ${kind.name}`);
      };
      place(tree, null);
      place(wall, 0);
      await expectAsLoaded();
      placements.undo();
      placements.undo();
      await expectAsLoaded();
    },
    SAMPLE_TIMEOUT_MS,
  );
});
