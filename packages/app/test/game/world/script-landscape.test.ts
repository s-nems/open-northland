import { TERRAIN_MARGIN, TERRAIN_OPEN } from '@open-northland/content/catalog/terrain';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { buildCollisionTerrain } from '@open-northland/content/map/collision';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import {
  GfxPattern,
  GROUND_LAND,
  GROUND_VOID,
  GROUND_WATER,
  HEX_EDGE,
  TrianglePatternType,
} from '@open-northland/data';
import { LandscapePlacements } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { decodedTerrain, meadowMap } from '../../../../content/test/support/world-maps.js';
import {
  buildScriptLandscapeTerrain,
  patchedScriptLandscapeTerrain,
  scriptLandscapeTypes,
} from '../../../src/game/world/script-landscape.js';

const IR: ContentIr = {
  landscape: [
    { typeId: 85, id: 'chest_wooden' },
    { typeId: 86, id: 'chest_magical' },
  ],
  landscapeGfx: [
    {
      index: 12,
      editName: 'block',
      logicType: 1,
      walkBlockAreas: [[1, 0, 0, 1]],
      buildBlockAreas: [[1, -1, 0, 3]],
    },
    { index: 13, editName: 'fx smoke', logicType: 1 },
    { index: 14, editName: 'fx fire small', logicType: 1 },
    { index: 15, editName: 'fx wave', logicType: 1 },
    { index: 16, editName: 'similar block decor', logicType: 1 },
    { index: 17, editName: 'test stone', logicType: 15, maxValency: 23 },
    { index: 18, editName: 'bush 01 fruits', logicType: 11 },
    { index: 19, editName: 'chest wooden', logicType: 85 },
    { index: 20, editName: 'chest magical', logicType: 86 },
    { index: 21, editName: 'bush 01 empty', logicType: 9 },
    { index: 22, editName: 'bush 01 flower', logicType: 10 },
  ],
  gatheringPipeline: [{ goodType: 9, goodId: 'stone', harvest: { landscapeType: 15, gfxIndices: [17] } }],
};

describe('script landscape content', () => {
  it('classifies explicit graphics without conflating their shared void logic type', () => {
    const types = scriptLandscapeTypes(IR);
    expect(types.map((t) => [t.typeId, t.groups])).toEqual([
      [12, ['blocker']],
      [13, ['fx2', 'smoke']],
      [14, ['fx2', 'smoke']],
      [15, ['wave']],
      [16, []],
      [17, []],
      [18, []],
      [19, []],
      [20, []],
      [21, []],
      [22, []],
    ]);
    expect(types[0]?.walk).toEqual([{ dx: 0, dy: 0 }]);
    expect(types[0]?.build).toEqual([
      { dx: -1, dy: 0 },
      { dx: 0, dy: 0 },
      { dx: 1, dy: 0 },
    ]);
    expect(types[5]?.resource).toMatchObject({
      gfxIndex: 17,
      remaining: 23,
      deposit: { initial: 23, levels: 23 },
    });
    expect(types[5]?.resource).not.toHaveProperty('x');
    expect(types[6]?.bush).toEqual({ gfxIndex: 18, stage: 'ripe' });
    // A naked or flowering bush draws from its fruited twin and grows on from its own stage.
    expect(types[9]?.bush).toEqual({ gfxIndex: 18, stage: 'bare' });
    expect(types[10]?.bush).toEqual({ gfxIndex: 18, stage: 'flowering' });
    expect(types[7]?.chest).toEqual({ kind: 'wooden', gfxIndex: 19 });
    expect(types[8]?.chest).toEqual({ kind: 'magical', gfxIndex: 20 });
  });

  it("caps a type's level at the lower maximum valency and takes its ground from its logic type", () => {
    const types = scriptLandscapeTypes({
      landscape: [
        { typeId: 40, id: 'pile', maxValency: 6, allowedOnLand: true },
        { typeId: 41, id: 'buoy', maxValency: 2, allowedOnWater: true },
        { typeId: 42, id: 'anything', maxValency: 100, allowedOnEverything: true },
      ],
      landscapeGfx: [
        { index: 0, editName: 'small pile', logicType: 40, maxValency: 5 },
        { index: 1, editName: 'buoy', logicType: 41, maxValency: 9 },
        { index: 2, editName: 'marker', logicType: 42, maxValency: 1 },
        { index: 3, editName: 'unbound', logicType: 43, maxValency: 4 },
      ],
    });
    expect(types.map((t) => [t.typeId, t.maxLevel, t.ground])).toEqual([
      [0, 5, { anywhere: false, land: true, water: false }],
      [1, 2, { anywhere: false, land: false, water: true }],
      [2, 1, { anywhere: true, land: false, water: false }],
      [3, undefined, undefined],
    ]);
  });

  it('expands each attach area row into a run of points east of its offset', () => {
    const [plate] = scriptLandscapeTypes({
      landscapeGfx: [
        {
          index: 0,
          editName: 'triggerplate',
          logicType: 1,
          attachAreas: [
            [-1, -2, 2],
            [3, 0, 1],
          ],
        },
      ],
    });
    expect(plate?.attach).toEqual([
      { dx: -1, dy: -2 },
      { dx: 0, dy: -2 },
      { dx: 3, dy: 0 },
    ]);
  });

  it('keeps ground unblocked and preserves placement ids, levels and resource ownership', () => {
    const ground = meadowMap(2, 2, IR);
    const map = {
      ...ground,
      objects: {
        types: ['missing', 'block', 'test stone', 'bush 01 fruits', 'chest wooden'],
        placements: [0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 2, 1, 4],
        levels: [1, 4, 2, 1, 52],
      },
    };
    const before = JSON.stringify(map);
    const terrain = buildScriptLandscapeTerrain(map, IR);
    expect(terrain.typeIds).toEqual(buildCollisionTerrain(ground, IR).typeIds);
    const placements = terrain.landscapes?.placements ?? [];
    const listed =
      placements instanceof LandscapePlacements
        ? Array.from({ length: placements.length }, (_, i) => placements.at(i))
        : placements;
    expect(listed).toEqual([
      { id: 1, typeId: 12, hx: 1, hy: 1, level: 4 },
      { id: 2, typeId: 17, hx: 2, hy: 2, level: 2, resourceBacked: true },
      { id: 3, typeId: 18, hx: 3, hy: 3, level: 1, resourceBacked: true },
      { id: 4, typeId: 19, hx: 2, hy: 1, level: 52, resourceBacked: true },
    ]);
    expect(JSON.stringify(map)).toBe(before);
  });

  it('keeps a bridge deck walkable over open water and joins it to the shore', () => {
    const ir: ContentIr = {
      ...IR,
      gfxPatterns: [
        GfxPattern.parse({ id: 1, editName: 'dry', logicType: 2 }),
        GfxPattern.parse({ id: 2, editName: 'wet', logicType: 1 }),
      ],
      trianglePatternTypes: [
        TrianglePatternType.parse({
          type: 2,
          humanCanWalkOn: true,
          houseCanBeBuildOn: true,
          bioCanPlantOn: true,
        }),
        TrianglePatternType.parse({ type: 1, isWater: true }),
      ],
      landscapeGfx: [
        ...(IR.landscapeGfx ?? []),
        {
          index: 30,
          editName: 'bridge small 00',
          editGroups: ['misc_bridges'],
          logicType: 1,
          walkBlockAreas: [
            [1, 0, -1, 3],
            [1, 0, 1, 3],
          ],
          buildBlockAreas: [
            [1, 0, -1, 3],
            [1, 0, 0, 3],
            [1, 0, 1, 3],
          ],
        },
      ],
    };
    const width = 7; // wide enough that the deck and both banks clear the map frame
    const height = 6;
    const nodeWidth = width * 2;
    const anchor = { hx: 5, hy: 4 };
    const water = (cell: number): number => (cell % width === 3 ? 1 : 0);
    const map = lowerMapTerrain(
      decodedTerrain(width, height, {
        ground: {
          names: ['dry', 'wet'],
          a: Uint16Array.from({ length: width * height }, (_, cell) => water(cell)),
          b: Uint16Array.from({ length: width * height }, (_, cell) => water(cell)),
        },
        objects: {
          names: ['bridge small 00'],
          nodes: Uint32Array.of(anchor.hy * nodeWidth + anchor.hx),
          types: Uint16Array.of(0),
          levels: Uint8Array.of(1),
          owners: { nodes: new Uint32Array(0), seats: new Uint8Array(0) },
          chests: [],
        },
      }),
      ir,
    );
    const terrain = buildScriptLandscapeTerrain(map, ir);
    const node = (hx: number, hy: number): number => hy * terrain.width + hx;

    // The deck crosses the water column (dx 6 and 7) but not the parapet rows above and below it.
    expect(terrain.typeIds[node(7, 4)]).toBe(TERRAIN_MARGIN);
    expect(terrain.typeIds[node(8, 4)]).toBe(TERRAIN_OPEN);
    // The east shore is reachable from the deck over an edge the ground lattice alone keeps closed.
    const edges = terrain.groundEdges ?? [];
    expect((edges[node(7, 4)] ?? 0) & (1 << HEX_EDGE.EAST)).toBe(1 << HEX_EDGE.EAST);
    expect((edges[node(8, 4)] ?? 0) & (1 << HEX_EDGE.WEST)).toBe(1 << HEX_EDGE.WEST);
    // A deck stamps the base grid, so an objects edit with a bridge before or after builds whole.
    expect(patchedScriptLandscapeTerrain(terrain, map, ir, null, false)).toEqual(terrain);
    expect(patchedScriptLandscapeTerrain(terrain, map, ir, null, true)).toBeNull();
    const bare = { ...map, objects: { ...map.objects, types: [], placements: [] } };
    expect(patchedScriptLandscapeTerrain(terrain, bare, ir, null, true)).toBeNull();
    const plain = buildScriptLandscapeTerrain(bare, ir);
    expect(patchedScriptLandscapeTerrain(plain, map, ir, null, true)).toBeNull();
    expect(patchedScriptLandscapeTerrain(plain, bare, ir, null, true)).toEqual(plain);
  });

  it('gives each node its ground kind, water only where every triangle touching it is water', () => {
    const ir: ContentIr = {
      ...IR,
      gfxPatterns: [
        GfxPattern.parse({ id: 1, editName: 'dry', logicType: 2 }),
        GfxPattern.parse({ id: 2, editName: 'wet', logicType: 1 }),
      ],
      trianglePatternTypes: [
        TrianglePatternType.parse({ type: 2, isWater: false }),
        TrianglePatternType.parse({ type: 1, isWater: true }),
      ],
    };
    const map = lowerMapTerrain(
      decodedTerrain(3, 1, {
        ground: {
          names: ['dry', 'wet', 'unknown'],
          a: Uint16Array.of(0, 0, 2),
          b: Uint16Array.of(0, 1, 2),
        },
      }),
      ir,
    );
    // Only node (3,0) is touched by the half-wet cell's wet triangle alone. The unknown pattern counts
    // as walkable land; the dry one, which no one walks, as void.
    const V = GROUND_VOID;
    const W = GROUND_WATER;
    const L = GROUND_LAND;
    expect(buildScriptLandscapeTerrain(map, ir).groundKinds).toEqual(
      Uint8Array.of(V, V, V, W, L, L, V, V, V, L, L, L),
    );
    const sea = lowerMapTerrain(
      decodedTerrain(2, 1, {
        ground: { names: ['dry', 'wet'], a: Uint16Array.of(0, 1), b: Uint16Array.of(1, 1) },
      }),
      ir,
    );
    // The dry triangle claims its apex (0,0) and its west edge's midpoint (0,1); the rest is sea.
    expect(buildScriptLandscapeTerrain(sea, ir).groundKinds).toEqual(Uint8Array.of(V, W, W, W, V, W, W, W));
  });
});

describe('script landscape walls', () => {
  const WOOD = 5;
  const wallRow = (typeId: number, id: string, step: number, playerIdAllowed = true) => ({
    typeId,
    id,
    maxValency: 100,
    playerIdAllowed,
    transitions: [
      [9, typeId, 2, step, 0],
      [10, typeId, 2, -1, 0],
    ],
  });
  const wallIr = (playerIdAllowed: boolean): ContentIr => ({
    goods: [{ typeId: WOOD, id: 'wood' }],
    landscape: [
      wallRow(82, 'wall', 3, playerIdAllowed),
      wallRow(83, 'wall_gate_closed', 1, playerIdAllowed),
      wallRow(84, 'wall_gate_open', 1, playerIdAllowed),
    ],
    landscapeGfx: [
      { index: 691, editName: 'wall_01', logicType: 82, walkBlockAreas: [[1, 0, 0, 1]] },
      { index: 696, editName: 'gate_01', logicType: 83, walkBlockAreas: [[1, -2, 0, 5]] },
      {
        index: 700,
        editName: 'gate_01_open',
        logicType: 84,
        walkBlockAreas: [
          [1, -2, 0, 1],
          [1, 2, 0, 1],
        ],
      },
    ],
  });

  it('joins the player wall rows to their hitpoints, repair steps, gate pairs and wood', () => {
    // A post holds one and a half pools; a gate one per closed cell, its open state included. Each
    // valency point and repair step is a hundred hitpoints, applied after the valency rounds.
    expect(scriptLandscapeTypes(wallIr(true)).map((t) => t.wall)).toEqual([
      { maxHitpoints: 15_000, repairPerStrike: 500, construction: [{ goodType: WOOD, amount: 1 }] },
      {
        maxHitpoints: 50_000,
        repairPerStrike: 500,
        construction: [{ goodType: WOOD, amount: 1 }],
        gate: { open: false, counterpartGfxIndex: 700 },
      },
      {
        maxHitpoints: 50_000,
        repairPerStrike: 500,
        construction: [{ goodType: WOOD, amount: 1 }],
        gate: { open: true, counterpartGfxIndex: 696 },
      },
    ]);
  });

  it('leaves wall rows no player may own as scenery', () => {
    expect(scriptLandscapeTypes(wallIr(false)).map((t) => t.wall)).toEqual([undefined, undefined, undefined]);
  });
});
