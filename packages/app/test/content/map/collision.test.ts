import {
  type ContentSet,
  IR_VERSION,
  parseContentSet,
  type TerrainMapFile,
  type TerrainObjects,
} from '@open-northland/data';
import { groundTable, lowerTerrain, relowerTerrain } from '@open-northland/map-format';
import { buildTerrainGraph } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  NAV_LANDSCAPE_TYPES,
  TERRAIN_BARREN,
  TERRAIN_BLOCKED,
  TERRAIN_IMPASSABLE,
  TERRAIN_MARGIN,
  TERRAIN_OPEN,
} from '../../../src/catalog/terrain.js';
import type { CollisionIrView } from '../../../src/content/map/collision.js';
import {
  buildCollisionTerrain,
  isBridgeRecord,
  patchedCollisionTerrain,
} from '../../../src/content/map/collision.js';
import { decodedTerrain } from '../../support/world-maps.js';

/**
 * The decoded-map → sim collision join (content/map/collision.ts): synthetic fixtures shaped like the
 * real lanes (ground triangle patterns by name → logicType → the trianglepatterntypes walk/build
 * flags; object placements by name → the `[GfxLandscape]` walk/build areas), asserting each source
 * lands in its semantic terrain class.
 */

/** Cells padded around each fixture so it clears the map frame no ground edge enters. The rows are an
 *  even count, which keeps every cell's row parity and so the stagger. */
const PAD_COLUMNS = 3;
const PAD_ROWS = 2;
/** The node offset of a fixture's own node `(0, 0)` in its padded grid. */
const PAD_DX = 2 * PAD_COLUMNS;
const PAD_DY = 2 * PAD_ROWS;

/** The map the loader gives for `lanes` over `ir`'s ground rows, carrying `objects`. */
function loweredMap(
  lanes: ReturnType<typeof padded>,
  patterns: readonly string[],
  objects: TerrainObjects,
  ir: Pick<CollisionIrView, 'gfxPatterns' | 'trianglePatternTypes'>,
): TerrainMapFile {
  const ground = { names: patterns, a: Uint16Array.from(lanes.a), b: Uint16Array.from(lanes.b) };
  const grounds = groundTable({
    patterns: ir.gfxPatterns ?? [],
    triangleTypes: ir.trianglePatternTypes ?? [],
  });
  return { ...lowerTerrain(decodedTerrain(lanes.width, lanes.height, { ground }), grounds), objects };
}

/** A fixture's two triangle lanes inside `PAD_*` cells of the `fill` pattern on every side. */
function padded(width: number, height: number, a: readonly number[], b: readonly number[], fill: number) {
  const W = width + 2 * PAD_COLUMNS;
  const H = height + 2 * PAD_ROWS;
  const outA = new Array<number>(W * H).fill(fill);
  const outB = new Array<number>(W * H).fill(fill);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const to = (row + PAD_ROWS) * W + col + PAD_COLUMNS;
      outA[to] = a[row * width + col] ?? fill;
      outB[to] = b[row * width + col] ?? fill;
    }
  }
  return { width: W, height: H, a: outA, b: outB };
}

/** A 6×4-cell map (a 12×8 half-cell collision grid inside its padding): meadow ground except one
 *  all-water, one half-water, one mountain, one snow and one sand cell, plus one placed tree. */
function fixtureMap() {
  const W = 6;
  const H = 4;
  const meadow = 0;
  const water = 1;
  const mountain = 2;
  const snow = 3;
  const sand = 4;
  const a = new Array<number>(W * H).fill(meadow);
  const b = new Array<number>(W * H).fill(meadow);
  a[1 * W + 1] = water; // both triangles water: the cell is impassable
  b[1 * W + 1] = water;
  a[1 * W + 2] = water; // half-water shoreline: triangle B is still land
  b[2 * W + 4] = mountain;
  a[0 * W + 4] = snow;
  a[3 * W + 1] = sand; // walk+build but no biocanplanton - the whole cell must reject the plough
  return loweredMap(
    padded(W, H, a, b, meadow),
    ['meadow 01', 'water 01', 'mountain 01', 'snow 01', 'sand 01'],
    {
      types: ['tree deciduous 01'],
      // Two trees on the 2W×2H grid: one anchored on an EVEN half-cell row (4, 6) - stamped
      // verbatim - and one on an ODD row (8, 3), whose odd-dy rows take the parity shift.
      placements: [4 + PAD_DX, 6 + PAD_DY, 0, 8 + PAD_DX, 3 + PAD_DY, 0],
      levels: [3, 3],
    },
    IR,
  );
}

const IR = {
  gfxPatterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
    { editName: 'mountain 01', logicType: 3 },
    { editName: 'snow 01', logicType: 7 },
    { editName: 'sand 01', logicType: 4 },
  ],
  // The real table's flag shapes: land walk+build+plant, water neither, mountain + snow walk-only,
  // sand walk+build but NOT plantable (`biocanplanton` belongs to land alone).
  trianglePatternTypes: [
    { type: 2, humanCanWalkOn: true, houseCanBeBuildOn: true, bioCanPlantOn: true },
    { type: 1, humanCanWalkOn: false, houseCanBeBuildOn: false },
    { type: 3, humanCanWalkOn: true, houseCanBeBuildOn: false },
    { type: 7, humanCanWalkOn: true, houseCanBeBuildOn: false },
    { type: 4, humanCanWalkOn: true, houseCanBeBuildOn: true },
  ],
  landscapeGfx: [
    {
      editName: 'tree deciduous 01',
      // Full state 3: a 1-node trunk body + a 3-node build ring row above it (the real rows' shape;
      // offsets are HALF-CELL offsets - even-row anchors stamp them verbatim, odd-row anchors
      // parity-shift the odd-dy rows, which the two placements below pin).
      walkBlockAreas: [
        [3, 0, 0, 1],
        [1, 2, 0, 1], // a LOWER state's row on a DIFFERENT node - the full-state collapse must drop it
      ],
      buildBlockAreas: [
        [3, -1, -1, 3],
        [3, -1, 0, 3],
      ],
    },
  ],
} satisfies CollisionIrView;

/** The bridge fixture's placement column: the west abutment. */
const BRIDGE_HX = 3;
/** The corridor's node row, and the placement's own (cell row 1's 2×2 block spans node rows 2..3).
 *  EVEN, so the parapet rows stamp verbatim - the parity shift has its own test above. */
const CORRIDOR_NODE_Y = 2;
/** The south parapet's node row: the bridge's walk body, one row off the corridor. */
const PARAPET_NODE_Y = 3;

/**
 * `specjalna_mosty_na_rzece` in miniature: two land banks split by a water column, crossed at cell
 * row 1 by the fully-water cell no walker could enter before the bridge deck carried one. The
 * bridge's walk area is a parapet outline like the real records - two rails with the crossing
 * corridor open between them - so the deck itself has to make the crossing walkable.
 */
function bridgeMap(bridgeName = 'bridge stone') {
  const W = 5;
  const H = 3;
  const meadow = 0;
  const water = 1;
  const a = new Array<number>(W * H).fill(meadow);
  const b = new Array<number>(W * H).fill(meadow);
  for (const row of [0, 1, 2]) {
    a[row * W + 2] = water;
    b[row * W + 2] = water;
  }
  // Padded with water, so the banks join only over the bridge.
  return loweredMap(
    padded(W, H, a, b, water),
    ['meadow 01', 'water 01'],
    { types: [bridgeName], placements: [BRIDGE_HX + PAD_DX, CORRIDOR_NODE_Y + PAD_DY, 0], levels: [1] },
    IR,
  );
}

const BRIDGE_IR = {
  gfxPatterns: IR.gfxPatterns,
  trianglePatternTypes: IR.trianglePatternTypes,
  landscapeGfx: [
    {
      editName: 'bridge stone',
      editGroups: ['misc_bridges'],
      // The two parapet rails (dy ±1), leaving the anchor's own row open - the hollow outline the
      // real `LogicWalkBlockArea` records draw. The build area covers the corridor as well, plus a
      // row of pier/abutment stonework outside each parapet that must not walk over water.
      walkBlockAreas: [
        [1, 0, -1, 4],
        [1, 0, 1, 4],
      ],
      buildBlockAreas: [
        [1, 0, -2, 4],
        [1, 0, -1, 4],
        [1, 0, 0, 4],
        [1, 0, 1, 4],
        [1, 0, 2, 4],
      ],
    },
  ],
} satisfies CollisionIrView;

/** The same crossing under the ice bridge's record: the pack files it with the dungeon ice walls. */
const ICE_BRIDGE_IR = {
  ...BRIDGE_IR,
  landscapeGfx: BRIDGE_IR.landscapeGfx.map((g) => ({
    ...g,
    editName: 'ice bridge',
    editGroups: ['xMissionCD_Dungeon', 'xMissionCD_ice wall'],
  })),
} satisfies CollisionIrView;

/** The minimum content a collision grid needs to become a graph: `buildTerrainGraph` resolves node
 *  typeIds through `landscape` alone, so the economy tables stay empty. */
function collisionContent(): ContentSet {
  return parseContentSet({
    manifest: { version: IR_VERSION, generatedFrom: { data: 'collision.test' } },
    goods: [],
    jobs: [],
    buildings: [],
    landscape: [...NAV_LANDSCAPE_TYPES],
  });
}

describe('buildCollisionTerrain', () => {
  // The join returns the sim's HALF-CELL grid (2W×2H nodes); `at` indexes the fixture's NODE
  // coordinates, inside its padding.
  const grid = buildCollisionTerrain(fixtureMap(), IR);
  const at = (x: number, y: number): number => {
    const v = grid.typeIds[(y + PAD_DY) * grid.width + x + PAD_DX];
    if (v === undefined) throw new Error(`(${x},${y}) out of the fixture grid`);
    return v;
  };

  it('classes plain meadow ground open, ignoring the raw landscape-lane typeIds', () => {
    expect(at(0, 0)).toBe(TERRAIN_OPEN);
    expect(at(11, 7)).toBe(TERRAIN_OPEN); // cell (5,3)'s far corner node
  });

  it('blocks a node only when every ground triangle touching it is a no-walk class', () => {
    // Water cell (1,1) centres on node (3,2). The midpoint its two triangles share touches nothing
    // else and floods; its centre, a corner the meadow triangles around it share, still walks.
    expect(at(3, 3)).toBe(TERRAIN_IMPASSABLE);
    expect(at(3, 2)).toBe(TERRAIN_MARGIN);
  });

  it('keeps a half-water shoreline cell walkable but unbuildable', () => {
    // Cell (2,1) is water on triangle A, meadow on B: the original walks it (a walkable triangle
    // wins its node), and the build refusal stays conservative.
    expect(at(4, 2)).toBe(TERRAIN_MARGIN);
    expect(at(5, 3)).toBe(TERRAIN_MARGIN);
  });

  it('classes walkable-but-unbuildable ground (mountain, snow) as margin, not impassable', () => {
    expect(at(8, 4)).toBe(TERRAIN_MARGIN); // mountain cell (4,2), triangle B - walkable in the real table
    expect(at(8, 0)).toBe(TERRAIN_MARGIN); // snow cell (4,0), triangle A
  });

  it('classes walk+build ground with no biocanplanton (sand) as barren - open to all but the plough', () => {
    expect(at(2, 6)).toBe(TERRAIN_BARREN); // sand cell (1,3), triangle A - the whole cell rejects sowing
    expect(at(3, 7)).toBe(TERRAIN_BARREN);
  });

  it("stamps a placed object's full-state walk body as blocked and its build ring as margin", () => {
    expect(at(4, 6)).toBe(TERRAIN_BLOCKED); // the trunk at its anchor node (walk-block wins over its own build ring)
    expect(at(6, 6)).toBe(TERRAIN_OPEN); // the lower-state row's node (anchor+2) - collapsed away
    // The build-only ring nodes around it (dy=-1 row spans hx 3..5; dy=0 row spans hx 3,5).
    expect(at(3, 5)).toBe(TERRAIN_MARGIN);
    expect(at(4, 5)).toBe(TERRAIN_MARGIN);
    expect(at(5, 5)).toBe(TERRAIN_MARGIN);
    expect(at(3, 6)).toBe(TERRAIN_MARGIN);
    expect(at(5, 6)).toBe(TERRAIN_MARGIN);
  });

  it("shifts an odd-row anchor's odd-dy rows one node +x (the original lmwb parity rule)", () => {
    expect(at(8, 3)).toBe(TERRAIN_BLOCKED); // the trunk on its own anchor node (dy 0 - never shifts)
    // The dy=-1 build row (odd dy) spans dx -1..1 but stamps at hx 8..10, one node +x.
    expect(at(8, 2)).toBe(TERRAIN_MARGIN);
    expect(at(9, 2)).toBe(TERRAIN_MARGIN);
    expect(at(10, 2)).toBe(TERRAIN_MARGIN);
    expect(at(7, 2)).toBe(TERRAIN_OPEN); // where the unshifted stamp would have landed
    // The dy=0 build row (even dy) stays verbatim: hx 7 and 9 flank the trunk.
    expect(at(7, 3)).toBe(TERRAIN_MARGIN);
    expect(at(9, 3)).toBe(TERRAIN_MARGIN);
  });

  it('recognizes the ice bridge although the pack files it with the dungeon ice walls', () => {
    // The ice bridge is not in `misc_bridges`: the pack ships it in the dungeon's wall group, so its
    // name is what separates it from the walls around it.
    expect(
      isBridgeRecord({ editName: 'ice bridge', editGroups: ['xMissionCD_Dungeon', 'xMissionCD_ice wall'] }),
    ).toBe(true);
    expect(
      isBridgeRecord({
        editName: 'iceDungeon_wall_01',
        editGroups: ['xMissionCD_Dungeon', 'xMissionCD_ice wall'],
      }),
    ).toBe(false);
    expect(isBridgeRecord({ editName: 'bridge wood 01', editGroups: ['misc_bridges'] })).toBe(true);
  });

  it('routes a crossing through the bridge corridor, not over its parapet', () => {
    const g = buildCollisionTerrain(bridgeMap(), BRIDGE_IR);
    const graph = buildTerrainGraph(collisionContent(), g);
    const componentAt = (x: number, y: number): number =>
      graph.componentOf(graph.nodeAt(x + PAD_DX, y + PAD_DY));
    const nodeAt = (x: number, y: number): number => g.typeIds[(y + PAD_DY) * g.width + x + PAD_DX] as number;

    // The parapet is a walk body like any other object's: settlers do not stand on the rail.
    expect(nodeAt(BRIDGE_HX, PARAPET_NODE_Y)).toBe(TERRAIN_BLOCKED);
    // The deck between the rails walks and refuses a building, over the open-water cell too.
    expect(nodeAt(BRIDGE_HX, CORRIDOR_NODE_Y)).toBe(TERRAIN_MARGIN);
    expect(nodeAt(BRIDGE_HX + 1, CORRIDOR_NODE_Y)).toBe(TERRAIN_MARGIN);

    // West bank and east bank are one component. Guarding the label against -1 first, or two
    // unwalkable banks would satisfy the equality vacuously.
    const westBank = componentAt(0, CORRIDOR_NODE_Y);
    expect(westBank).toBeGreaterThanOrEqual(0);
    expect(componentAt(g.width - 2 * PAD_DX - 1, CORRIDOR_NODE_Y)).toBe(westBank);
  });

  it('carries the ice bridge deck over open water though it sits in the dungeon wall group', () => {
    const g = buildCollisionTerrain(bridgeMap('ice bridge'), ICE_BRIDGE_IR, { objectBlocks: 'bridgeDecks' });
    const nodeAt = (x: number, y: number): number => g.typeIds[(y + PAD_DY) * g.width + x + PAD_DX] as number;

    // Without the name rule the record is no bridge, its corridor stays unclaimed build cells and the
    // water column cuts both banks apart.
    expect(nodeAt(BRIDGE_HX, CORRIDOR_NODE_Y)).toBe(TERRAIN_MARGIN);
    const graph = buildTerrainGraph(collisionContent(), g);
    const componentAt = (x: number, y: number): number =>
      graph.componentOf(graph.nodeAt(x + PAD_DX, y + PAD_DY));
    expect(componentAt(0, CORRIDOR_NODE_Y)).toBeGreaterThanOrEqual(0);
    expect(componentAt(g.width - 2 * PAD_DX - 1, CORRIDOR_NODE_Y)).toBe(componentAt(0, CORRIDOR_NODE_Y));
  });

  it('takes no road or palisade on the deck, while the bank beside it keeps them', () => {
    const g = buildCollisionTerrain(bridgeMap(), BRIDGE_IR, { objectBlocks: 'bridgeDecks' });
    const laneAt = (x: number, y: number): number =>
      g.noRoadsOrWalls?.[(y + PAD_DY) * g.width + x + PAD_DX] ?? 0;

    expect(laneAt(BRIDGE_HX, CORRIDOR_NODE_Y)).toBe(1);
    expect(laneAt(BRIDGE_HX + 1, CORRIDOR_NODE_Y)).toBe(1);
    expect(laneAt(0, CORRIDOR_NODE_Y)).toBe(0);

    const graph = buildTerrainGraph(collisionContent(), g);
    const nodeAt = (x: number, y: number) => graph.nodeAt(x + PAD_DX, y + PAD_DY);
    expect(graph.allowsRoadOrWall(nodeAt(BRIDGE_HX, CORRIDOR_NODE_Y))).toBe(false);
    expect(graph.allowsRoadOrWall(nodeAt(0, CORRIDOR_NODE_Y))).toBe(true);
  });

  it('keeps the deck when the ground under a placed bridge is patched', () => {
    const map = bridgeMap();
    const built = buildCollisionTerrain(map, BRIDGE_IR, { objectBlocks: 'bridgeDecks' });
    const everyNode = { minHx: 0, maxHx: built.width - 1, minHy: 0, maxHy: built.height - 1 };

    const patched = patchedCollisionTerrain(built, map, BRIDGE_IR, everyNode);

    expect(patched).toEqual(built);
    const graph = buildTerrainGraph(collisionContent(), built).patched(patched, everyNode);
    const componentAt = (x: number, y: number): number =>
      graph.componentOf(graph.nodeAt(x + PAD_DX, y + PAD_DY));
    expect(componentAt(built.width - 2 * PAD_DX - 1, CORRIDOR_NODE_Y)).toBe(componentAt(0, CORRIDOR_NODE_Y));
    expect(componentAt(0, CORRIDOR_NODE_Y)).toBeGreaterThanOrEqual(0);
  });

  it('keeps the water beside the bridge closed when only the deck walks', () => {
    const g = buildCollisionTerrain(bridgeMap(), BRIDGE_IR, { objectBlocks: 'bridgeDecks' });
    const nodeAt = (x: number, y: number): number => g.typeIds[(y + PAD_DY) * g.width + x + PAD_DX] as number;

    // The build block's pier rows outside the parapets lie over the water column too, but they are
    // not the deck: no land painted beside the rails may turn into a walkway.
    // Both pier rows reach the open water of the column (node dx 2 is the water-kind corner of the
    // cell); they must stay shut. Their dx 1/3 neighbours are shoreline land the ground rule already
    // walks, so the deck cannot be the only walkable class there.
    expect(nodeAt(BRIDGE_HX + 2, CORRIDOR_NODE_Y - 2)).toBe(TERRAIN_IMPASSABLE);
    expect(nodeAt(BRIDGE_HX + 2, CORRIDOR_NODE_Y + 2)).toBe(TERRAIN_IMPASSABLE);
  });

  it('adds only the deck walkability when the landscape overlay owns the other object blocks', () => {
    const g = buildCollisionTerrain(bridgeMap(), BRIDGE_IR, { objectBlocks: 'bridgeDecks' });
    const nodeAt = (x: number, y: number): number => g.typeIds[(y + PAD_DY) * g.width + x + PAD_DX] as number;

    // The parapet is left to the dynamic overlay, so the base grid leaves its land open.
    expect(nodeAt(BRIDGE_HX, PARAPET_NODE_Y)).toBe(TERRAIN_OPEN);
    // The deck still carries the crossing over the open-water cell.
    expect(nodeAt(BRIDGE_HX, CORRIDOR_NODE_Y)).toBe(TERRAIN_MARGIN);
    const graph = buildTerrainGraph(collisionContent(), g);
    const componentAt = (x: number, y: number): number =>
      graph.componentOf(graph.nodeAt(x + PAD_DX, y + PAD_DY));
    expect(componentAt(0, CORRIDOR_NODE_Y)).toBeGreaterThanOrEqual(0);
    expect(componentAt(g.width - 2 * PAD_DX - 1, CORRIDOR_NODE_Y)).toBe(componentAt(0, CORRIDOR_NODE_Y));
  });

  it('preserves the cell elevation lane for simulation height rules', () => {
    const elevation = [0, 3, 8, 11];
    const grounds = groundTable({ patterns: IR.gfxPatterns, triangleTypes: IR.trianglePatternTypes });
    const raised = lowerTerrain(decodedTerrain(2, 2, { elevation: Uint8Array.from(elevation) }), grounds);
    expect(buildCollisionTerrain(raised, IR).elevation).toEqual(Uint8Array.from(elevation));
  });

  it('patches the collision of an edited box to what the edited map builds', () => {
    const width = 24;
    const height = 20;
    const grounds = groundTable({ patterns: IR.gfxPatterns, triangleTypes: IR.trianglePatternTypes });
    const names = IR.gfxPatterns.map(({ editName }) => editName);
    let seed = 3;
    const roll = (below: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor(seed / 65_536) % below;
    };
    const lanes = () => Uint16Array.from({ length: width * height }, () => roll(names.length));
    for (let round = 0; round < 40; round++) {
      const before = decodedTerrain(width, height, { ground: { names, a: lanes(), b: lanes() } });
      const map = lowerTerrain(before, grounds);
      const a = before.ground.a.slice();
      const b = before.ground.b.slice();
      const box = { minCol: roll(width - 4), maxCol: 0, minRow: roll(height - 4), maxRow: 0 };
      const cells = { ...box, maxCol: box.minCol + roll(4), maxRow: box.minRow + roll(4) };
      for (let row = cells.minRow; row <= cells.maxRow; row++) {
        for (let col = cells.minCol; col <= cells.maxCol; col++) {
          a[row * width + col] = roll(names.length);
          b[row * width + col] = roll(names.length);
        }
      }
      const after = { ...before, ground: { names, a, b } };
      const relowered = relowerTerrain(map, after, grounds, { cells, nodes: null });
      if (relowered === null) throw new Error('a terrain of current names lowers again');
      const patched = patchedCollisionTerrain(
        buildCollisionTerrain(map, IR),
        relowered.map,
        IR,
        relowered.nodes,
      );
      expect(patched, `round ${round}`).toEqual(buildCollisionTerrain(lowerTerrain(after, grounds), IR));
    }
  });
});
