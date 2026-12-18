import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { decodeTerrainDocument, lowerMapTerrain, mapGroundTable } from '@open-northland/content/map/ground';
import { lowerMapScript } from '@open-northland/content/map/loader';
import { mapFetch } from '@open-northland/content/map-source/index';
import {
  type MapObjectsData,
  mapObjectLoaders,
  walkFootprintReach,
} from '@open-northland/content/object-gfx/objects';
import {
  type ContentSet,
  HALF_CELLS_PER_CELL,
  type LoweredMapScript,
  mapLobbySlots,
  PLACEMENT_STRIDE,
  type TerrainEntities,
} from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import {
  decodedTerrainOf,
  type EditorTerrain,
  type MapModel,
  NO_OBJECT,
  openMapModel,
  writeEditorDocument,
} from '@open-northland/editor/model';
import {
  houseOf,
  joinedStart,
  type LandscapeKind,
  landscapeKinds,
  type NewOwnedUnit,
  placedAs,
  placeLandscapeObject,
  placeOwned,
  startReach,
  unitsNear,
} from '@open-northland/editor/objects';
import {
  addOffer,
  addSeats,
  commitPlayersEdit,
  commitSeatDeletion,
  copyStart,
  deleteSeat,
  freeSeats,
  headquartersOf,
  KIT_IDS,
  moveStart,
  NEW_OFFER,
  placeStart,
  playerStep,
  type StartChange,
  scriptEdit,
  setKit,
  setTribe,
  startOf,
} from '@open-northland/editor/players';
import { deleteRules } from '@open-northland/editor/rules';
import {
  type BrushTool,
  beginBrushStroke,
  beginRoadStroke,
  brushFootprint,
  commitWeather,
  roadFootprint,
  withWeatherArea,
} from '@open-northland/editor/terrain';
import { changeKind, commitKindChange } from '@open-northland/editor/texts';
import {
  encodeTerrain,
  idNumber,
  MetaDocument,
  type RuleId,
  ScriptDocument,
  TerrainDocument,
  transitionRef,
  writeMapDocument,
} from '@open-northland/map-format';
import {
  type DecorHandle,
  type DecorRow,
  isDecorRow,
  type MapObjectSprite,
  makeBrightnessField,
  makeElevationField,
  spriteOfRow,
  terrainMapToScene,
} from '@open-northland/render';
import { nodeOfPosition } from '@open-northland/sim';
import { mapSession } from '@open-northland/world/game/match/session-url';
import {
  isBuilding,
  isSettler,
  isSignpost,
  isVehicle,
  isWildlife,
  ownerPlayerOf,
  positionOf,
} from '@open-northland/world/game/snapshot/index';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { describe, expect, it, vi } from 'vitest';
import { loadMapDocuments } from '../../../../editor-ui/src/save/documents.js';
import { playerChoices } from '../../../../editor-ui/src/units/choices.js';
import { startGround, startRefusal } from '../../../../editor-ui/src/units/start-ground.js';
import { bindModelToView } from '../../../../editor-ui/src/view/bridge.js';
import { createGroundScene } from '../../../../editor-ui/src/view/ground.js';
import { createDrawnLandscape, type LandscapeSurface } from '../../../../editor-ui/src/view/landscape.js';
import { groundRulesOf } from '../../../../editor-ui/src/view/scene.js';
import { buildEditorWorld, type EditorWorld } from '../../../../editor-ui/src/view/world/build.js';
import { createEditorWorldBuilder } from '../../../../editor-ui/src/view/world/rebuild.js';
import { samePlain } from '../../../../editor-ui/src/view/world/same-plain.js';
import { unitsAtRest, withoutEnemies } from '../../../../editor-ui/src/view/world/still.js';
import { animalsOnStoredNodes } from '../../../../editor-ui/src/view/world/stored-animals.js';
import { createTerrainOutbox } from '../../../../editor-ui/src/view/world/terrain-post.js';
import {
  hasRealIr,
  loadContentUnderTest,
  rawIrUnderTest,
  servedContentFile,
  servedTerrain,
} from '../helpers.js';
import { realLoweredScript } from '../real-map-world.js';

/**
 * The editor's view of a served map against the game's: the scene lanes, the landscape objects and the
 * world the view draws from the map's model equal what a match draws from the same documents, at the
 * start and after an edit of the model.
 */

/** Every atlas loads as one that holds a frame of each bob, so the objects are placed without art. */
vi.mock('@open-northland/content/ir/load', async (original) => {
  const frame = { x: 0, y: 0, width: 4, height: 4, offsetX: 0, offsetY: 0 };
  const atlas = { width: 4, height: 4, frames: { get: () => frame } };
  return {
    ...(await original<typeof import('@open-northland/content/ir/load')>()),
    loadLayer: async () => ({ source: {}, atlas }),
  };
});

vi.mock('@open-northland/content/map-source/index', async (original) => ({
  ...(await original<typeof import('@open-northland/content/map-source/index')>()),
  mapFetch: async () => servedContentFile,
}));

/** A campaign map with the longest script, a multiplayer map, a fortress map of many computer seats,
 *  the map with the most cells and the map with the most units and objects. */
const SAMPLE_MAPS = [
  'walhalla',
  'magiczny_las',
  'specjalna_forteca_ragnarok',
  'lowcypustyni2',
  'wielka_kolonizacja_iii_1_0',
];
/** The multiplayer map each tribe's kits are placed on, and the tribe whose starts are then moved,
 *  given another kit, copied and built on. */
const KIT_MAP = 'magiczny_las';
const FIRST_TRIBE = 'viking';
/** The fortress map on which two computer seats are deleted, and the map with the longest script,
 *  whose seat 1 many rules name. */
const FORTRESS_MAP = 'specjalna_forteca_ragnarok';
const DELETED_FORTRESS_SEATS: readonly number[] = [7, 6];
const RULES_MAP = 'walhalla';
const DELETED_RULES_SEAT: number = 1;
/** The maps a building and a settler are placed on in Obiekty: a desert scenario of people and the
 *  campaign map with the longest script. */
const OWNED_MAPS = ['lowcypustyni2', 'walhalla'];
/** How far round a seat's first unit, and in what steps, a unit placed in Obiekty looks for a node, in
 *  nodes. */
const OWNED_SEARCH = { reach: 80, step: 3 } as const;
/** How far east the moved start is tried, in nodes, the nearest first. */
const MOVE_STEPS = [6, -6, 10, -10, 14, -14];

/** A snapshot entity's kind as the script's units name it. */
function kindOf(entity: Parameters<typeof positionOf>[0]): string {
  if (isBuilding(entity)) return 'building';
  if (isVehicle(entity)) return 'vehicle';
  if (isSignpost(entity)) return 'signpost';
  if (isWildlife(entity)) return 'animal';
  return isSettler(entity) ? 'person' : 'other';
}
/** Building each sample's worlds; a hang guard sized for a contended machine. */
const SAMPLE_TIMEOUT_MS = 600_000;
/** The maps built again at other heights: each cell this much higher than the cell before, wrapped
 *  below the highest a cell takes. */
const HEIGHT_MAPS = ['walhalla', 'wielka_kolonizacja_iii_1_0'];
const HILL_STEP = 37;
const MAX_HEIGHT = 256;
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
const PLACE = { name: { key: 'test', params: {} }, stage: 'objects' } as const;
/** The side of the square of cells the synthetic stroke edits. */
const STROKE_CELLS = 11;
/** The brush every tool paints with, and how far apart the tools' strokes lie, in cells. */
const BRUSH = { size: 7, shape: 'circle' } as const;
const BRUSH_STROKES_APART = 5;
/** The tint, the road and the weather area the tools' test lays at the map's middle. */
const TINT_COLOUR = 0x675e57;
const ROAD_WIDTH_NODES = 3;
const ROAD_NODES = 12;
const WEATHER_NODES = 20;
const WEATHER_DENSITY = 4000;
/** The name a change of the map's kind gives the rules of its new ending. */
const KIND_ENDING_LABEL = (choice: string) => ({
  folder: `Koniec: ${choice}`,
  group: (seat: number) => `Główny budynek: gracz ${seat}`,
});

interface Sample {
  readonly ir: ContentIr;
  readonly model: MapModel;
  readonly script: LoweredMapScript | null;
  readonly entities: TerrainEntities | null;
}

async function openSample(mapId: string): Promise<Sample> {
  const ir = rawIrUnderTest() as ContentIr;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the IR under test has no ground rows');
  const loaded = await loadMapDocuments(mapId, names, await mapFetch(mapId), false);
  if (loaded.map === null) throw new Error(`${mapId} does not open in the editor`);
  const model = openMapModel(loaded.map, loaded.assets);
  const lowered = lowerMapScript(model.main.script, ir, {
    texts: model.main.texts,
    meta: model.meta,
    mainScript: null,
  });
  return { ir, model, script: lowered.script, entities: lowered.entities };
}

/** The entities and node facts of the match an observer starts on the documents the game loads, with no
 *  seat an enemy of another as the editor builds it. */
async function matchStart(mapId: string, ir: ContentIr) {
  const lowered = realLoweredScript(mapId);
  const script = lowered?.script ?? null;
  const { merge } = await loadContentUnderTest();
  const { sim, extras } = buildMapWorldFromInputs({
    map: servedTerrain(mapId),
    ir,
    script: script === null ? null : withoutEnemies(script),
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
  const snapshot = sim.snapshot();
  return {
    tick: snapshot.tick,
    entities: snapshot.entities.filter((entity) => !statics.has(entity.id)),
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
    elevation: Array.from(scene.elevation ?? []),
    brightness: Array.from(scene.brightness ?? []),
  };
}

/** A layer that holds what the landscape put on it: its sprites, and its rows by handle. */
function layerOf(): { readonly surface: LandscapeSurface; readonly drawn: () => Set<MapObjectSprite> } {
  const sprites = new Set<MapObjectSprite>();
  const rows = new Map<DecorHandle, DecorRow>();
  let next = 0;
  const rowAt = (handle: DecorHandle): DecorRow => {
    const row = rows.get(handle);
    if (row === undefined) throw new Error(`no row ${handle}`);
    return row;
  };
  const surface: LandscapeSurface = {
    changeMapObjects: (removed, moves, added, _build, change) => {
      for (const object of removed) sprites.delete(object);
      for (const handle of change?.removed ?? []) rows.delete(handle);
      for (const [from, to] of moves) if (sprites.delete(from)) sprites.add(to);
      for (const [handle, row] of change?.moved ?? []) rows.set(handle, row);
      const handles: DecorHandle[] = [];
      for (const entry of added) {
        if (!isDecorRow(entry)) sprites.add(entry);
        else {
          handles.push(next);
          rows.set(next++, entry);
        }
      }
      return handles;
    },
    mapObjectRowSprite: (handle) => spriteOfRow(rowAt(handle)),
    mapObjectRow: rowAt,
    compareMapObjectRow: (handle, row) => {
      const held = rowAt(handle);
      if (held.lift === row.lift && held.brightness === row.brightness && held.tint === row.tint)
        return 'same';
      return held.look === row.look ? 'moved' : 'other';
    },
  };
  return { surface, drawn: () => new Set([...sprites, ...[...rows.values()].map(spriteOfRow)]) };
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

/** Where a start may first stand on a coarse walk of the map's nodes, as the Players stage refuses one. */
const START_SEARCH_STEP = 8;

/** `script` with a start of `kit` for each of `seats` on the first ground of `world` it may take, as
 *  the Players stage refuses one, the starts before it standing. */
function placedStarts(
  script: ScriptDocument,
  seats: readonly { readonly seat: number; readonly kit: (typeof KIT_IDS)[number] }[],
  content: ContentSet,
  world: EditorWorld,
): ScriptDocument {
  const choices = playerChoices(content, { content: (_kind, slug) => slug, stance: (stance) => stance });
  const ground = startGround({ hexes: world.hexes, snapshot: world.snapshot }, choices.footprint, null);
  let next = script;
  for (const { seat, kit } of seats) {
    const tribe = next.seats.find((entry) => entry.seat === seat)?.tribe ?? '';
    const headquarters = choices.houses.headquarters(tribe);
    if (headquarters === undefined) throw new Error(`${tribe} has a headquarters`);
    const others = next.seats.flatMap((entry) => {
      const start = headquartersOf(next.units, entry.seat, choices.isHeadquarters);
      return start === undefined ? [] : [{ seat: entry.seat, hx: start.hx, hy: start.hy }];
    });
    const shape = { kind: 'building', ...headquarters } as const;
    const placed = (): ScriptDocument | null => {
      for (let hy = 0; hy < ground.height; hy += START_SEARCH_STEP) {
        for (let hx = 0; hx < ground.width; hx += START_SEARCH_STEP) {
          if (startRefusal(ground, world, shape, { hx, hy }, others) !== null) continue;
          const change = placeStart(next, seat, kit, choices.houses, { hx, hy }, ground);
          if (change !== null && 'script' in change) return change.script;
        }
      }
      return null;
    };
    const change = placed();
    if (change === null) throw new Error(`no ground on the map takes the start of seat ${seat}`);
    next = change;
  }
  return next;
}

/** `model`'s script with a new player whose usual kit stands where its start may on `world`. */
function placedStart(model: MapModel, content: ContentSet, world: EditorWorld): ScriptDocument {
  const script = addSeats(model.main.script, model.editor.kind, 1);
  const seat = freeSeats(model.main.script)[0];
  if (seat === undefined) throw new Error('the map has room for a start');
  return placedStarts(script, [{ seat, kit: 'usual' }], content, world);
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
        layerOf().surface,
        async () => ({ entries: [] }),
        0,
        new Uint8Array(terrain.width * terrain.height),
      );
      const bands: MapObjectsData[] = [];
      await landscape.load((band) => bands.push(band));
      const named = ({ types, placements, levels }: MapObjectsData) =>
        Array.from({ length: placements.length / PLACEMENT_STRIDE }, (_, ordinal) => [
          placements[ordinal * PLACEMENT_STRIDE],
          placements[ordinal * PLACEMENT_STRIDE + 1],
          types[placements[ordinal * PLACEMENT_STRIDE + 2] ?? -1],
          levels?.[ordinal],
        ]);
      expect(bands.flatMap(named)).toEqual(named(game.objects));

      const { merge } = await loadContentUnderTest();
      const build = createEditorWorldBuilder({ ir, content: merge.content });
      const world = build({ terrain: { kind: 'whole', terrain }, script, entities });
      const match = await matchStart(mapId, ir);
      // Every entity is the match's, standing as it spawned, and an animal on the node its record stores.
      const tribes = new Map(merge.content.tribes.map((row) => [row.id, row.typeId]));
      expect(world.snapshot.entities).toEqual(
        animalsOnStoredNodes(unitsAtRest(match.entities, match.tick), entities?.animals ?? [], (species) =>
          tribes.get(species),
        ),
      );
      expect(world.hexes.facts).toEqual(match.facts);
    },
    SAMPLE_TIMEOUT_MS,
  );

  it.each(HEIGHT_MAPS)(
    '%s: builds the same world at other heights, which a world never reads, so an edit of them builds none',
    async (mapId) => {
      const { ir, model } = await openSample(mapId);
      const { merge } = await loadContentUnderTest();
      const lowered = lowerMapScript(model.main.script, ir, {
        texts: model.main.texts,
        meta: model.meta,
        mainScript: null,
      });
      const worldOf = (terrain: EditorTerrain): EditorWorld =>
        createEditorWorldBuilder({ ir, content: merge.content })({
          terrain: { kind: 'whole', terrain },
          ...lowered,
        });
      const { terrain } = model.main;
      const elevation = terrain.lanes.elevation.map((_, cell) => (cell * HILL_STEP) % MAX_HEIGHT);
      const flat = worldOf(terrain);
      const hilly = worldOf({ ...terrain, lanes: { ...terrain.lanes, elevation } });
      for (const part of Object.keys(flat) as (keyof EditorWorld)[])
        expect({ part, same: samePlain(hilly[part], flat[part]) }).toEqual({ part, same: true });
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
        lowerMapScript(model.main.script, ir, {
          texts: model.main.texts,
          meta: model.meta,
          mainScript: null,
        });
      const build = createEditorWorldBuilder(content);
      const opened = build({ terrain: { kind: 'whole', terrain }, ...lowered() });

      // Unit edits: the first unit leaves the map, and a new player's start stands with the usual kit
      // on the first open ground the start may take. The world is built on the terrain kept.
      const { units } = model.main.script;
      expect(units.length).toBeGreaterThan(1);
      model.setDocument(null, 'script', { ...model.main.script, units: units.slice(1) }, ['units']);
      model.setDocument(null, 'script', placedStart(model, merge.content, opened), ['units', 'seats']);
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
      const drawn = layerOf();
      const landscape = createDrawnLandscape(
        terrain,
        drawn.surface,
        mapObjectLoaders(ir, ...fields).landscape,
        walkFootprintReach(ir),
        ground.moved,
      );
      await landscape.load();
      const bridge = bindModelToView({
        model,
        subMap: null,
        renderer: { updateTerrainRegion: () => {}, finishTerrainEdit: () => {}, updateRoadKinds: () => {} },
        ground,
        landscape,
        waves: { groundChanged: () => {}, objectsChanged: () => {} },
        colours: null,
        world: { request: () => {}, idle: () => Promise.resolve(), behind: () => false },
        nextFrame: (step) => setTimeout(step),
        drawn: {
          tintsChanged: () => {},
          heightsChanged: () => {},
          unitsChanged: () => {},
          roadsChanged: () => {},
          wallsChanged: () => {},
        },
        onWorldStale: () => {},
        onGroundDrawn: () => {},
        onGroundSettled: () => {},
        onTerrainReplaced: () => {},
        onScopeGone: () => undefined,
      });
      /** The lanes and the objects the view holds against a lowering and a load of the map as it stands. */
      const expectAsLoaded = async (): Promise<void> => {
        await bridge.idle();
        const whole = terrainMapToScene(lowerMapTerrain(decodedTerrainOf(terrain), ir));
        expect(drawnLanes(ground.drawn)).toEqual(drawnLanes(whole));
        const loaded = layerOf();
        const unmoved = new Uint8Array(width * height);
        await createDrawnLandscape(
          terrain,
          loaded.surface,
          mapObjectLoaders(ir, ...fields).landscape,
          0,
          unmoved,
        ).load();
        expect(placed(drawn.drawn())).toEqual(placed(loaded.drawn()));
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
        { kind: 'smooth', strength: 2, target: 'plane' },
        { kind: 'level', height: 90 },
      ];
      const history = createHistory();
      const footprint = brushFootprint(BRUSH, width, height);
      const options = { protectHandPicked: false };
      const strokeOf = (tool: BrushTool, column: number): void => {
        const brush = beginBrushStroke(model, history, null, rules, tool, options, STEP.name);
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
      const tree = kinds.find((kind) => kind.grows && absent(kind));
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

  it.each(SAMPLE_MAPS)(
    '%s: plays a tint, a road and a weather area as the edited documents load, and undoes them byte for byte',
    async (mapId) => {
      const { ir, model } = await openSample(mapId);
      const terrain = model.main.terrain;
      const { merge } = await loadContentUnderTest();
      const content = { ir, content: merge.content };
      const texts = () => ({
        terrain: writeMapDocument(TerrainDocument, encodeTerrain(decodedTerrainOf(terrain))),
        script: writeMapDocument(ScriptDocument, model.main.script),
      });
      const original = texts();
      const lowered = () =>
        lowerMapScript(model.main.script, ir, {
          texts: model.main.texts,
          meta: model.meta,
          mainScript: null,
        });
      // The view's world: the whole terrain once, then what each edit changed, as its worker gets them.
      const outbox = createTerrainOutbox(model, null);
      const build = createEditorWorldBuilder(content);
      const posted = () => {
        const post = outbox.take();
        return build({ terrain: post === null ? null : structuredClone(post), ...lowered() });
      };
      posted();

      const rules = groundRulesOf(ir);
      const history = createHistory();
      const { width, height } = terrain;
      const column = Math.floor(width / 2);
      const row = Math.floor(height / 2);
      const tint = beginBrushStroke(
        model,
        history,
        null,
        rules,
        { kind: 'tint', colour: TINT_COLOUR, landOnly: true },
        { protectHandPicked: true },
        STEP.name,
      );
      const brush = brushFootprint(BRUSH, width, height);
      tint.stamp(brush.stamp(column, row));
      tint.stamp(brush.stamp(column + 1, row + 1));
      tint.end();
      const road = beginRoadStroke(model, history, null, rules, 'lay', STEP.name, null);
      const nodes = roadFootprint(ROAD_WIDTH_NODES, width, height);
      for (let step = 0; step < ROAD_NODES; step++)
        road.stamp(nodes.stamp(2 * column - step, 2 * row + step));
      road.end();
      const area = {
        kind: 'snow' as const,
        min: { hx: 2 * column - WEATHER_NODES, hy: 2 * row - WEATHER_NODES },
        max: { hx: 2 * column + WEATHER_NODES, hy: 2 * row + WEATHER_NODES },
        density: WEATHER_DENSITY,
      };
      commitWeather(model, history, null, (script) => withWeatherArea(script, terrain, area), STEP.name);
      const edited = texts();
      expect(edited.terrain).not.toBe(original.terrain);
      expect(edited.script).not.toBe(original.script);

      // A full load of the edited documents, as the game reads their text.
      const map = lowerMapTerrain(decodeTerrainDocument(JSON.parse(edited.terrain)), ir);
      const script = lowerMapScript(ScriptDocument.parse(JSON.parse(edited.script)), ir, {
        texts: model.main.texts,
        meta: model.meta,
        mainScript: null,
      });
      const loaded = buildEditorWorld({ map, ...script, ir, content: merge.content }).world;
      const shown = posted();
      expect(shown).toEqual(loaded);
      // The tint lane the scene lights the ground by, the road the walk graph holds and the weather
      // the mission starts with.
      expect(Array.from(loaded.landscapeEdits.tints)).toEqual(Array.from(terrain.lanes.tints));
      expect(loaded.landscapeEdits.tints).toContain(TINT_COLOUR);
      const laid = loaded.snapshot.entities.flatMap((entity) => {
        const shard = entity.components.RoadShard as { readonly nodes?: readonly number[] } | undefined;
        return shard?.nodes ?? [];
      });
      expect(laid.length).toBeGreaterThan(0);
      expect(laid.every((node) => terrain.lanes.roads[node] === 1)).toBe(true);
      const { kind, ...rectangle } = area;
      expect(script.script?.weather).toContainEqual({ weather: kind, ...rectangle });

      while (history.undo() !== null);
      expect(texts()).toEqual(original);
    },
    SAMPLE_TIMEOUT_MS,
  );

  it.each(SAMPLE_MAPS)(
    '%s: turns into the other kind of map as one step whose undo gives back the meta, editor and script documents byte for byte',
    async (mapId) => {
      const { model } = await openSample(mapId);
      const texts = () => ({
        meta: writeMapDocument(MetaDocument, model.meta),
        editor: writeEditorDocument(model.editor),
        script: writeMapDocument(ScriptDocument, model.main.script),
      });
      const original = texts();
      const history = createHistory();
      const other = model.editor.kind === 'skirmish' ? 'scenario' : 'skirmish';
      const change = changeKind(model.meta, model.editor, model.main.script, other, KIND_ENDING_LABEL);
      expect(change.refused).toBeNull();
      commitKindChange(model, history, change);
      expect([model.editor.kind, texts().meta === original.meta]).toEqual([other, false]);
      history.undo();
      expect([texts(), history.nextUndo]).toEqual([original, null]);
    },
    SAMPLE_TIMEOUT_MS,
  );

  it.each([
    [FORTRESS_MAP, DELETED_FORTRESS_SEATS],
    [RULES_MAP, [DELETED_RULES_SEAT]],
  ] as const)(
    '%s: deleted players and a new trade offer load as the game loads them once the emptied rules go',
    async (mapId, seats) => {
      const { ir, model } = await openSample(mapId);
      const { merge } = await loadContentUnderTest();
      const history = createHistory();
      const emptied = new Set<RuleId>();
      for (const seat of seats) {
        const deletion = deleteSeat(model.main, seat);
        for (const rule of deletion.lost.rules) emptied.add(rule);
        commitSeatDeletion(model, history, deletion);
      }
      // An offer in the first building of a player that stays: in its group, or in a group of its own.
      const building = model.main.script.units.find((unit) => unit.kind === 'building');
      if (building === undefined) throw new Error(`${mapId} keeps a building`);
      const base = model.main.script;
      const offered = addOffer(base, building.id, NEW_OFFER, 'Faktoria');
      expect(offered.refused).toBeNull();
      commitPlayersEdit(model, history, scriptEdit(playerStep('offer', { seat: 0 }), base, offered.script));

      // The game's full load of the documents, as it reads their text: a rule field the deletion emptied
      // refuses the map until the author fills it or drops the rule.
      const neighbours = { texts: model.main.texts, meta: model.meta, mainScript: null };
      const text = (edited: ScriptDocument) =>
        ScriptDocument.parse(JSON.parse(writeMapDocument(ScriptDocument, edited)));
      expect(emptied.size).toBeGreaterThan(0);
      expect(() => lowerMapScript(text(model.main.script), ir, neighbours)).toThrow();
      const fixed = deleteRules(model.main.script, [...emptied], 'remove').script;
      const terrainText = writeMapDocument(
        TerrainDocument,
        encodeTerrain(decodedTerrainOf(model.main.terrain)),
      );
      const lowered = lowerMapScript(text(fixed), ir, neighbours);
      const script = lowered.script;
      const { sim } = buildMapWorldFromInputs({
        map: lowerMapTerrain(decodeTerrainDocument(JSON.parse(terrainText)), ir),
        ir,
        script,
        entities: lowered.entities,
        content: merge.content,
        session: mapSession(
          new URLSearchParams({ player: 'observer', seed: '1' }),
          script === null ? [] : mapLobbySlots(script),
        ),
        missions: false,
        save: null,
      });
      // Nothing of the deleted players stands: no unit, wall or gate.
      const left = sim.snapshot().entities.filter((entity) => seats.includes(ownerPlayerOf(entity) ?? -1));
      expect(left).toEqual([]);
      const group = fixed.groups.find(
        (each) => each.kind === 'buildings' && each.trades?.includes(NEW_OFFER) === true,
      );
      expect(script?.tradeAgreements).toContainEqual(
        expect.objectContaining({
          missionId: group === undefined ? undefined : idNumber(group.id),
          giveAmount: NEW_OFFER.give.amount,
        }),
      );
    },
    SAMPLE_TIMEOUT_MS,
  );

  it.each(OWNED_MAPS)(
    '%s: a building and a settler placed in Obiekty for a player load as units of that player',
    async (mapId) => {
      const { ir, model } = await openSample(mapId);
      const terrain = model.main.terrain;
      const { merge } = await loadContentUnderTest();
      const build = createEditorWorldBuilder({ ir, content: merge.content });
      const neighbours = { texts: model.main.texts, meta: model.meta, mainScript: null };
      const choices = playerChoices(merge.content, {
        content: (_kind, slug) => slug,
        stance: (stance) => stance,
      });
      const ships = new Set(
        merge.content.vehicles.filter((row) => row.passengerSlots > 0).map((row) => row.id),
      );
      const sails = (vehicle: string) => ships.has(vehicle);
      // The first open player that owns a unit, whose first unit the search starts from.
      const entry = model.main.script.seats.find(
        (row) => row.control !== 'none' && model.main.script.units.some((unit) => unit.seat === row.seat),
      );
      const origin = model.main.script.units.find((unit) => unit.seat === entry?.seat);
      if (entry === undefined || origin === undefined)
        throw new Error(`${mapId} has an open player with a unit`);
      const { seat, tribe } = entry;
      const set = choices.buildingSets.find((row) => row.nation === tribe)?.id ?? tribe;
      const house = choices
        .buildingsOf(tribe)
        .map(({ slug }) => choices.houseIn(set, slug))
        .find((record) => record !== undefined && !choices.isHeadquarters(record));
      if (house === undefined) throw new Error(`${tribe} raises a building besides its headquarters`);

      /** `script` with `unit` on the first node round the player's first unit that Obiekty takes. */
      const placedNear = (script: ScriptDocument, unit: NewOwnedUnit): ScriptDocument => {
        const world = build({
          terrain: { kind: 'whole', terrain },
          ...lowerMapScript(script, ir, neighbours),
        });
        const { width, height } = world.hexes;
        const { reach, step } = OWNED_SEARCH;
        const seatReach = startReach(script, seat, choices.isHeadquarters, width, height);
        const near = unitsNear(script.units);
        for (let dy = -reach; dy <= reach; dy += step) {
          for (let dx = -reach; dx <= reach; dx += step) {
            const at = { hx: origin.hx + dx, hy: origin.hy + dy };
            if (at.hx < 0 || at.hy < 0 || at.hx >= width || at.hy >= height) continue;
            const start = joinedStart(seatReach, at);
            const ground = startGround(
              { hexes: world.hexes, snapshot: world.snapshot },
              choices.footprint,
              start === null ? null : { seat, units: start.units },
            );
            const shape =
              unit.kind === 'building'
                ? ({ kind: 'building', ...houseOf(unit) } as const)
                : ({ kind: 'person' } as const);
            if (
              startRefusal(ground, { hexes: world.hexes, snapshot: world.snapshot }, shape, at, []) !== null
            )
              continue;
            const change = placeOwned(script, unit, at, { ground, start, sails, near });
            if ('script' in change) return change.script;
          }
        }
        throw new Error(`no node near the first unit of player ${seat} takes a ${unit.kind}`);
      };
      let script = placedNear(model.main.script, { kind: 'building', seat, ...house });
      const newcomer = placedAs({ tribe, job: choices.people[0]?.slug ?? '' }, seat, tribe, choices.played);
      if (newcomer === undefined) throw new Error(`${tribe} has nobody of its first trade`);
      script = placedNear(script, newcomer);
      const [building, settler] = script.units.slice(-2);
      expect([building?.kind, settler?.kind]).toEqual(['building', 'person']);

      // The game's full load of the documents as it reads their text.
      const text = ScriptDocument.parse(JSON.parse(writeMapDocument(ScriptDocument, script)));
      const lowered = lowerMapScript(text, ir, neighbours);
      const terrainText = writeMapDocument(TerrainDocument, encodeTerrain(decodedTerrainOf(terrain)));
      const { sim } = buildMapWorldFromInputs({
        map: lowerMapTerrain(decodeTerrainDocument(JSON.parse(terrainText)), ir),
        ir,
        script: lowered.script,
        entities: lowered.entities,
        content: merge.content,
        session: mapSession(
          new URLSearchParams({ player: 'observer', seed: '1' }),
          lowered.script === null ? [] : mapLobbySlots(lowered.script),
        ),
        missions: false,
        save: null,
      });
      const snapshot = sim.snapshot();
      const stood = new Set(
        snapshot.entities.flatMap((entity) => {
          const position = positionOf(entity, snapshot.tick);
          if (position === undefined) return [];
          const node = nodeOfPosition(position.x, position.y);
          return [`${ownerPlayerOf(entity)}:${kindOf(entity)}:${node.hx},${node.hy}`];
        }),
      );
      for (const unit of [building, settler])
        expect(stood.has(`${seat}:${unit?.kind}:${unit?.hx},${unit?.hy}`)).toBe(true);
    },
    SAMPLE_TIMEOUT_MS,
  );

  it(
    "places each tribe's start with each kit as the game loads it: every unit the kit holds stands",
    async () => {
      const { ir, model } = await openSample(KIT_MAP);
      const terrain = model.main.terrain;
      const { merge } = await loadContentUnderTest();
      const build = createEditorWorldBuilder({ ir, content: merge.content });
      const lowered = (script: ScriptDocument) =>
        lowerMapScript(script, ir, { texts: model.main.texts, meta: model.meta, mainScript: null });
      const opened = build({ terrain: { kind: 'whole', terrain }, ...lowered(model.main.script) });
      const choices = playerChoices(merge.content, {
        content: (_kind, slug) => slug,
        stance: (stance) => stance,
      });
      const free = freeSeats(model.main.script).slice(0, KIT_IDS.length);
      expect(free).toHaveLength(KIT_IDS.length);
      expect(choices.tribes.length).toBeGreaterThan(1);
      for (const { slug: tribe } of choices.tribes) {
        let script = addSeats(model.main.script, model.editor.kind, KIT_IDS.length);
        for (const seat of free) script = setTribe(script, seat, tribe, choices.played);
        script = placedStarts(
          script,
          free.map((seat, at) => ({ seat, kit: KIT_IDS[at] ?? 'usual' })),
          merge.content,
          opened,
        );
        expectLoaded(tribe, script);
        if (tribe !== FIRST_TRIBE) continue;
        // Every other edit of a start, each loaded as the game loads it: a move, another kit and a copy
        // over the other starts. The richest start moves and is copied; the headquarters alone takes a
        // kit. A building added to a start is Obiekty's placement, loaded above.
        const [kitted] = free;
        const moving = free.at(-1);
        if (moving === undefined || kitted === undefined) throw new Error('two seats');
        const groundOf = (now: ScriptDocument, seat: number) => {
          const world = build({ terrain: null, ...lowered(now) });
          const start = startOf(now, seat, choices.isHeadquarters, world.hexes.width, world.hexes.height);
          return startGround(
            { hexes: world.hexes, snapshot: world.snapshot },
            choices.footprint,
            start === null ? null : { seat, units: start.units },
          );
        };
        const edited = (change: StartChange | null): ScriptDocument => {
          if (change === null || 'refused' in change)
            throw new Error(`the edit was refused: ${JSON.stringify(change)}`);
          return change.script;
        };
        const hq = startOf(script, moving, choices.isHeadquarters, 1, 1)?.headquarters;
        if (hq === undefined) throw new Error('the moved seat has a start');
        let moved: ScriptDocument | null = null;
        for (const step of MOVE_STEPS) {
          const change = moveStart(
            script,
            moving,
            { hx: hq.hx + step, hy: hq.hy },
            groundOf(script, moving),
            choices.isHeadquarters,
          );
          if (change !== null && 'script' in change) {
            moved = change.script;
            break;
          }
        }
        if (moved === null) throw new Error('the start moves nowhere near its node');
        script = moved;
        expectLoaded(`${tribe} moved`, script);
        script = edited(setKit(script, kitted, 'modest', groundOf(script, kitted), choices.isHeadquarters));
        expectLoaded(`${tribe} kit`, script);
        const copied = copyStart(
          script,
          moving,
          choices.houses,
          (seat) => groundOf(script, seat),
          choices.isHeadquarters,
        );
        if ('refused' in copied) throw new Error(`the copy was refused: ${copied.refused}`);
        script = copied.script;
        expectLoaded(`${tribe} copied`, script);
      }

      /** Every unit of the edited seats stands, as its kind, on its node in a full load of `script`. */
      function expectLoaded(what: string, script: ScriptDocument): void {
        const world = createEditorWorldBuilder({ ir, content: merge.content })({
          terrain: { kind: 'whole', terrain },
          ...lowered(script),
        });
        const stood = new Set(
          world.snapshot.entities.flatMap((entity) => {
            const position = positionOf(entity, world.snapshot.tick);
            if (position === undefined) return [];
            const node = nodeOfPosition(position.x, position.y);
            return [`${ownerPlayerOf(entity)}:${kindOf(entity)}:${node.hx},${node.hy}`];
          }),
        );
        const kits = script.units.filter((unit) => free.includes(unit.seat as number));
        expect(kits.length).toBeGreaterThan(KIT_IDS.length);
        const missing = kits.filter((unit) => !stood.has(`${unit.seat}:${unit.kind}:${unit.hx},${unit.hy}`));
        expect({ what, missing }).toEqual({ what, missing: [] });
      }
    },
    SAMPLE_TIMEOUT_MS,
  );
});
