import { JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { GfxPattern, mapLobbySlots, type TerrainMapFile, TrianglePatternType } from '@open-northland/data';
import {
  type EditorTerrain,
  editorTerrainOf,
  IN_SET,
  type LanePatch,
  NO_OBJECT,
  type TerrainLane,
} from '@open-northland/editor/model';
import {
  entitiesWith,
  NODE_FACT,
  nodeSetIndexOf,
  positionOfNode,
  Simulation,
  TerrainGraph,
} from '@open-northland/sim';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { sandboxContent } from '@open-northland/world/game/sandbox/content/index';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { describe, expect, it, vi } from 'vitest';
import { authoredMapFile, decodedTerrain } from '../../../../../content/test/support/world-maps.js';
import {
  AUTHORED_ENTITIES,
  AUTHORED_ROWS,
  scriptEntities,
} from '../../../../../world/test/support/authored-entities.js';
import { loweredScript } from '../../../../../world/test/support/lowered-script.js';
import { buildEditorWorld, type EditorWorld } from '../../../../src/editor/view/world/build.js';
import { NO_ENTITY_VALUE } from '../../../../src/editor/view/world/entity-values.js';
import { createEditorWorldBuilder } from '../../../../src/editor/view/world/rebuild.js';
import { withoutEnemies } from '../../../../src/editor/view/world/still.js';
import type { TerrainPost } from '../../../../src/editor/view/world/terrain-post.js';

const WALL_TYPE = 82;
const WOOD = 5;
const TREE_TYPE = 4;

/** The authored join rows as a served IR document, as the map world's tests read them, with a palisade
 *  post and a tree a match spawns as a harvestable. */
const IR: ContentIr = {
  ...(AUTHORED_ROWS as ContentIr),
  landscape: [
    {
      typeId: WALL_TYPE,
      id: 'wall',
      maxValency: 100,
      playerIdAllowed: true,
      transitions: [
        [9, WALL_TYPE, 2, 3, 0],
        [10, WALL_TYPE, 2, -1, 0],
      ],
    },
  ],
  landscapeGfx: [
    { index: 691, editName: 'wall_01', logicType: WALL_TYPE },
    { index: 10, editName: 'tree', logicType: TREE_TYPE },
  ],
  gatheringPipeline: [
    { goodType: WOOD, goodId: 'wood', harvest: { landscapeType: TREE_TYPE, gfxIndices: [10] } },
  ],
};

/** Heights a hilly copy of the map climbs by from cell to cell, below the highest a cell takes. */
const HILL_STEP = 37;
const MAX_HEIGHT = 256;

/** Where AUTHORED_ENTITIES's builder stands. */
const BUILDER = { hx: 3, hy: 5 };

/** The authored map with a post of seat 0 at placement 1 between two trees. */
const MAP: TerrainMapFile = {
  ...authoredMapFile(),
  objects: { types: ['tree', 'wall_01'], placements: [6, 8, 0, 8, 8, 1, 10, 8, 0], owners: [null, 0, null] },
};

/** A person's seat and a computer's, whose control the match's session sets up in its second tick. */
const SEATS = loweredScript({
  players: [
    { player: 0, type: 'human', tribeId: 1, colorId: 0 },
    { player: 1, type: 'ai', tribeId: 1, colorId: 1 },
  ],
});
const UNITS = scriptEntities(AUTHORED_ENTITIES);

const INPUTS = { map: MAP, script: SEATS, entities: UNITS, ir: IR, content: null };
const NODE_WIDTH = MAP.width * 2;
const CELLS = MAP.width * MAP.height;
/** Where the wall post of {@link MAP} stands. */
const POST = { hx: 8, hy: 8 };

it('draws every entity as the start of a match without enemies has it, its id included', () => {
  const { world } = buildEditorWorld(INPUTS);
  const session = mapSession(new URLSearchParams({ player: 'observer', seed: '1' }), mapLobbySlots(SEATS));
  const script = withoutEnemies(SEATS);
  const match = buildMapWorldFromInputs({ ...INPUTS, script, session, missions: false, save: null });
  const statics = new Set<number>(match.extras.harvestablePlacements.map(([entity]) => entity));
  expect(statics.size).toBe(2);
  expect(world.snapshot.entities).toEqual(
    match.sim.snapshot().entities.filter((entity) => !statics.has(entity.id)),
  );
});

it('leaves the resource nodes to the static layer and draws the walls as entities', () => {
  const { world } = buildEditorWorld(INPUTS);
  expect(entitiesWith(world.snapshot, 'Resource')).toHaveLength(0);
  expect(entitiesWith(world.snapshot, 'Palisade')).toHaveLength(1);
  expect([...world.pooledNodes]).toEqual([POST.hy * NODE_WIDTH + POST.hx]);
});

it('reads no heights, so an edit of them alone leaves the world as it is', () => {
  const hilly = {
    ...MAP,
    elevation: Array.from(MAP.elevation, (_, cell) => (cell * HILL_STEP) % MAX_HEIGHT),
  };
  expect(hilly.elevation).not.toEqual(MAP.elevation);
  expect(buildEditorWorld({ ...INPUTS, map: hilly }).world).toEqual(buildEditorWorld(INPUTS).world);
});

it('builds on the terrain of an earlier world the world a fresh build gives', () => {
  const first = buildEditorWorld(INPUTS);
  if (first.terrain === null) throw new Error('a world on a map gives its terrain');
  const moved = scriptEntities({
    ...AUTHORED_ENTITIES,
    humans: [{ tribe: 'viking', role: 'builder', player: 0, hx: 5, hy: 7 }],
  });
  const second = buildEditorWorld({ ...INPUTS, entities: moved }, first.terrain);
  const third = buildEditorWorld(INPUTS, second.terrain ?? undefined);
  expect(third.terrain?.graph).toBe(first.terrain.graph);
  expect(second.world).toEqual(buildEditorWorld({ ...INPUTS, entities: moved }).world);
  expect(second.world.snapshot).not.toEqual(first.world.snapshot);
  expect(third.world).toEqual(first.world);
});

describe('the builder of one opened map', () => {
  const whole = (elevation = 0): TerrainPost => ({
    kind: 'whole',
    terrain: editorTerrainOf(
      decodedTerrain(MAP.width, MAP.height, { elevation: new Uint8Array(CELLS).fill(elevation) }),
    ),
  });
  const request = { terrain: null, script: SEATS, entities: UNITS };

  it('keeps the terrain of the build before for a request without one', () => {
    const build = createEditorWorldBuilder({ ir: IR, content: null });
    const first = build({ ...request, terrain: whole() });
    expect(build(request)).toEqual(first);
    expect(first).toEqual(
      buildEditorWorld({ ...INPUTS, map: lowerMapTerrain(decodedTerrain(MAP.width, MAP.height), IR) }).world,
    );
  });

  it('keeps the simulation of its newest world when that world is asked for again', () => {
    const build = createEditorWorldBuilder({ ir: IR, content: null });
    build({ ...request, terrain: whole() });
    const sim = build.simulation();
    build(request);
    expect(build.simulation()).toBe(sim);
  });

  it('builds on its terrain with the rows a patch carries written into it', () => {
    const build = createEditorWorldBuilder({ ir: IR, content: null });
    build({ ...request, terrain: whole() });
    const raised: TerrainPost = {
      kind: 'patch',
      names: {},
      fish: null,
      lanes: [
        {
          lane: 'elevation',
          stride: MAP.width,
          minX: 0,
          maxX: MAP.width - 1,
          minY: 0,
          maxY: MAP.height - 1,
          values: new Uint8Array(CELLS).fill(9),
        },
      ],
    };
    const fresh = createEditorWorldBuilder({ ir: IR, content: null });
    expect(build({ ...request, terrain: raised })).toEqual(fresh({ ...request, terrain: whole(9) }));
  });

  it('refuses a first request without the whole terrain', () => {
    const build = createEditorWorldBuilder({ ir: IR, content: null });
    expect(() => build(request)).toThrow(/carries the whole terrain/);
    expect(() => build({ ...request, terrain: { kind: 'patch', lanes: [], names: {}, fish: null } })).toThrow(
      /carries the whole terrain/,
    );
  });
});

describe('the builder of one opened map on content of its own', () => {
  /** Ground patterns of each walk class: land walks and builds, water neither, rock only walks. */
  const MEADOW = 0;
  const WATER = 1;
  const ROCK = 2;
  const NAMES = ['meadow 01', 'water 01', 'rock 01'];
  /** The triangle types the patterns classify as. */
  const LAND_TYPE = 2;
  const WATER_TYPE = 1;
  const ROCK_TYPE = 3;
  const GROUND_IR: ContentIr = {
    gfxPatterns: [
      GfxPattern.parse({ id: MEADOW, editName: NAMES[MEADOW], logicType: LAND_TYPE }),
      GfxPattern.parse({ id: WATER, editName: NAMES[WATER], logicType: WATER_TYPE }),
      GfxPattern.parse({ id: ROCK, editName: NAMES[ROCK], logicType: ROCK_TYPE }),
    ],
    trianglePatternTypes: [
      TrianglePatternType.parse({
        type: LAND_TYPE,
        humanCanWalkOn: true,
        houseCanBeBuildOn: true,
        bioCanPlantOn: true,
      }),
      TrianglePatternType.parse({ type: WATER_TYPE, isWater: true }),
      TrianglePatternType.parse({ type: ROCK_TYPE, humanCanWalkOn: true }),
    ],
    // A tree no gatherer fells, which blocks the node it stands on.
    landscapeGfx: [
      {
        index: 10,
        editName: 'tree',
        logicType: TREE_TYPE,
        walkBlockAreas: [[1, 0, 0, 1]],
        buildBlockAreas: [[1, 0, 0, 1]],
      },
    ],
  };
  /** The tree's index in the terrain's object names, and a level it blocks its node at. */
  const TREE = 0;
  const TREE_LEVEL = 1;
  const WIDTH = 8;
  const HEIGHT = 6;
  const NODES_WIDE = WIDTH * 2;
  const RAISED = 30;
  const content = { ir: GROUND_IR, content: sandboxContent() };
  const request = { terrain: null, script: null, entities: null };

  /** A meadow terrain with a water cell, as the editor holds it. */
  const opened = (): EditorTerrain => {
    const a = new Uint16Array(WIDTH * HEIGHT);
    a[2 * WIDTH + 3] = WATER;
    const none = new Uint32Array(0);
    const objects = {
      names: ['tree'],
      nodes: none,
      types: new Uint16Array(0),
      levels: new Uint8Array(0),
      owners: { nodes: none, seats: new Uint8Array(0) },
      chests: [],
    };
    return editorTerrainOf(
      decodedTerrain(WIDTH, HEIGHT, { ground: { names: NAMES, a, b: a.slice() }, objects }),
    );
  };
  /** `terrain` with lanes of its own, which a builder may write into. */
  const copyOf = (terrain: EditorTerrain): EditorTerrain => ({
    ...terrain,
    lanes: Object.fromEntries(
      Object.entries(terrain.lanes).map(([lane, values]) => [lane, values.slice()]),
    ) as unknown as EditorTerrain['lanes'],
  });
  /** One lane's box set to `value` in `terrain`, and the patch that carries its rows. */
  const edit = (
    terrain: EditorTerrain,
    lane: TerrainLane,
    stride: number,
    [minX, maxX, minY, maxY]: readonly [number, number, number, number],
    value: number,
  ): LanePatch => {
    const values = terrain.lanes[lane];
    for (let y = minY; y <= maxY; y++) values.fill(value, y * stride + minX, y * stride + maxX + 1);
    const rows: number[] = [];
    for (let y = minY; y <= maxY; y++)
      rows.push(...values.subarray(y * stride + minX, y * stride + maxX + 1));
    // A slice keeps the lane's own array type.
    const box = values.slice(0, rows.length);
    box.set(rows);
    return { lane, stride, minX, maxX, minY, maxY, values: box };
  };

  const patchOf = (patch: LanePatch): TerrainPost => ({
    kind: 'patch',
    lanes: [patch],
    names: {},
    fish: null,
  });

  it('patches its world to what a fresh build of the edited terrain gives', () => {
    const patched = vi.spyOn(TerrainGraph.prototype, 'patched');
    const terrain = opened();
    const build = createEditorWorldBuilder(content);
    build({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } });
    const lastCell: [number, number, number, number] = [WIDTH - 1, WIDTH - 1, HEIGHT - 1, HEIGHT - 1];
    const edits: readonly (readonly [TerrainLane, number, [number, number, number, number], number])[] = [
      // Water flooding an interior box, the ground under it turning to rock, then land again.
      ['groundA', WIDTH, [2, 4, 1, 3], WATER],
      ['groundB', WIDTH, [2, 4, 1, 3], WATER],
      ['groundA', WIDTH, [3, 3, 2, 2], ROCK],
      ['groundB', WIDTH, [2, 3, 1, 2], MEADOW],
      // Boxes on the map's border and in its corners.
      ['groundA', WIDTH, [0, 0, 0, HEIGHT - 1], WATER],
      ['groundB', WIDTH, [0, 1, 0, 1], WATER],
      ['groundA', WIDTH, lastCell, ROCK],
      ['elevation', WIDTH, [1, 5, 1, 4], RAISED],
      ['elevation', WIDTH, lastCell, RAISED],
      ['elevation', WIDTH, [0, WIDTH - 1, 0, 0], RAISED],
      ['roads', NODES_WIDE, [4, 9, 6, 6], IN_SET],
      ['roads', NODES_WIDE, [0, 0, 0, 3], IN_SET],
      // Trees planted, grown and one of them felled.
      ['objectType', NODES_WIDE, [2, 5, 8, 8], TREE],
      ['objectLevel', NODES_WIDE, [2, 5, 8, 8], TREE_LEVEL],
      ['objectType', NODES_WIDE, [3, 3, 8, 8], NO_OBJECT],
    ];
    for (const [lane, stride, box, value] of edits) {
      const patch = edit(terrain, lane, stride, box, value);
      const before = patched.mock.calls.length;
      const world = build({ ...request, terrain: { kind: 'patch', lanes: [patch], names: {}, fish: null } });
      const fresh = createEditorWorldBuilder(content)({
        ...request,
        terrain: { kind: 'whole', terrain: copyOf(terrain) },
      });
      expect(patched.mock.calls.length, `${lane} ${box.join(',')}`).toBe(before + 1);
      expect(world, `${lane} ${box.join(',')}`).toEqual(fresh);
    }
    // A unit edit builds on the patched terrain kept.
    expect(build(request)).toEqual(
      createEditorWorldBuilder(content)({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } }),
    );
    patched.mockRestore();
  });

  it('gives back the world of documents it made lately without a build, and builds its simulation when asked', () => {
    const lowerings = vi.spyOn(TerrainGraph.prototype, 'patched');
    const terrain = opened();
    const build = createEditorWorldBuilder(content);
    const fresh = (): EditorWorld =>
      createEditorWorldBuilder(content)({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } });
    const first = build({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } });
    const flooded = build({
      ...request,
      terrain: patchOf(edit(terrain, 'groundA', WIDTH, [5, 6, 1, 2], WATER)),
    });
    expect(flooded).not.toEqual(first);
    // An undo writes the rows back.
    expect(
      build({ ...request, terrain: patchOf(edit(terrain, 'groundA', WIDTH, [5, 6, 1, 2], MEADOW)) }),
    ).toBe(first);
    // The next build lowers the terrain again over both changes since the last one, once.
    const lowered = lowerings.mock.calls.length;
    expect(
      build({ ...request, terrain: patchOf(edit(terrain, 'elevation', WIDTH, [5, 6, 3, 4], RAISED)) }),
    ).toEqual(fresh());
    expect(lowerings.mock.calls.length).toBe(lowered + 1);
    expect(build({ ...request, terrain: patchOf(edit(terrain, 'elevation', WIDTH, [5, 6, 3, 4], 0)) })).toBe(
      first,
    );
    const freshBuilder = createEditorWorldBuilder(content);
    freshBuilder({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } });
    expect(build.simulation().snapshot()).toEqual(freshBuilder.simulation().snapshot());
    lowerings.mockRestore();
  });

  it('answers of the newest world it made after a later request was refused, of the terrain it was built on', () => {
    const terrain = opened();
    const build = createEditorWorldBuilder(content);
    build({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } });
    build({ ...request, terrain: patchOf(edit(terrain, 'groundA', WIDTH, [5, 6, 1, 2], WATER)) });
    const fresh = createEditorWorldBuilder(content);
    fresh({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } });
    const refusal = vi.spyOn(Simulation.prototype, 'step').mockImplementation(() => {
      throw new Error('refused');
    });
    try {
      expect(() =>
        build({ ...request, terrain: patchOf(edit(terrain, 'groundA', WIDTH, [2, 4, 1, 3], WATER)) }),
      ).toThrow('refused');
    } finally {
      refusal.mockRestore();
    }
    const answered = build.simulation();
    expect(answered.nodeFacts()).toEqual(fresh.simulation().nodeFacts());
    expect(answered.snapshot()).toEqual(fresh.simulation().snapshot());
  });

  it('builds after a rest the world a fresh build of its documents gives', () => {
    const terrain = opened();
    const build = createEditorWorldBuilder(content);
    build({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } });
    build.rest();
    const flooded = build({
      ...request,
      terrain: patchOf(edit(terrain, 'groundA', WIDTH, [5, 6, 1, 2], WATER)),
    });
    expect(flooded).toEqual(
      createEditorWorldBuilder(content)({ ...request, terrain: { kind: 'whole', terrain: copyOf(terrain) } }),
    );
  });

  it('keeps its worlds for a whole terrain equal to the one it holds, and builds anew for another', () => {
    const terrain = opened();
    const build = createEditorWorldBuilder(content);
    const whole = (): TerrainPost => ({ kind: 'whole', terrain: copyOf(terrain) });
    const first = build({ ...request, terrain: whole() });
    expect(build({ ...request, terrain: whole() })).toBe(first);
    edit(terrain, 'groundA', WIDTH, [5, 6, 1, 2], WATER);
    const flooded = build({ ...request, terrain: whole() });
    expect(flooded).not.toEqual(first);
    expect(flooded).toEqual(createEditorWorldBuilder(content)({ ...request, terrain: whole() }));
  });
});

it('names the resource nodes it leaves out by their good and graphic, and the builder by the hex he holds', () => {
  const { world } = buildEditorWorld(INPUTS);
  const held = (values: Int32Array) => [...values].filter((value) => value !== NO_ENTITY_VALUE);
  expect(held(world.resourceGoods)).toEqual([WOOD, WOOD]);
  // Both trees stand as the record of index 10.
  expect(held(world.resourceGraphics)).toEqual([10, 10]);
  const [builder] = entitiesWith(world.snapshot, 'Settler');
  const { hexes } = world;
  expect((hexes.facts[BUILDER.hy * hexes.width + BUILDER.hx] ?? 0) & NODE_FACT.held).toBe(NODE_FACT.held);
  expect(hexes.takerEntities[nodeSetIndexOf(hexes.taken, BUILDER.hx, BUILDER.hy)]).toBe(builder?.id);
});

it('stands two soldiers of seats at war still where they were placed, side by side', () => {
  /** Two cells side by side on one row. */
  const SIDE_BY_SIDE = [5, 7] as const;
  const ROW = 6;
  const soldier = (player: number, hx: number) => ({
    tribe: 'viking',
    role: 'soldier_unarmed',
    player,
    hx,
    hy: ROW,
  });
  const script = loweredScript({
    players: [
      { player: 0, type: 'human', tribeId: 1, colorId: 0 },
      { player: 1, type: 'human', tribeId: 1, colorId: 1 },
    ],
    diplomacy: [
      { from: 0, to: 1, state: 'enemy' },
      { from: 1, to: 0, state: 'enemy' },
    ],
  });
  const humans = SIDE_BY_SIDE.map((hx, player) => soldier(player, hx));
  const entities = scriptEntities({ buildings: [], humans, animals: [] });
  const rows = {
    ...IR,
    jobs: [{ typeId: JOB_SOLDIER, id: 'soldier_unarmed', name: 'soldier_unarmed' }],
  };
  const { snapshot } = buildEditorWorld({
    map: authoredMapFile(),
    script,
    entities,
    ir: rows,
    content: null,
  }).world;
  const soldiers = entitiesWith(snapshot, 'Settler');
  for (const acting of ['Engagement', 'CurrentAtomic', 'PathFollow', 'MoveGoal', 'WalkFacing'])
    expect(entitiesWith(snapshot, acting)).toEqual([]);
  expect(soldiers.map((entity) => entity.components.Position)).toEqual(
    SIDE_BY_SIDE.map((hx) => positionOfNode(hx, ROW)),
  );
});
