import {
  type FootprintCell,
  footprintCellDx,
  fullStateBlockAreaCells,
  GROUND_LAND,
  HALF_CELLS_PER_CELL,
  type LandscapeBlockArea,
  LOGIC_TYPE_NONE,
  type NodeBox,
  type TerrainMapFile,
  type TerrainObjects,
} from '@open-northland/data';
import type { TerrainMap } from '@open-northland/sim';
import {
  TERRAIN_BARREN,
  TERRAIN_BLOCKED,
  TERRAIN_IMPASSABLE,
  TERRAIN_MARGIN,
  TERRAIN_OPEN,
} from '../../catalog/terrain.js';
import { forEachPlacement } from './placements.js';

/**
 * The map → sim collision join: resolve a map's grid into the semantic terrain classes of
 * `catalog/terrain.ts`. Ground comes from each cell's two triangle patterns, joined `gfxPatterns` by name
 * → `logicType` → the `trianglepatterntypes.cif` row whose real `humancanwalkon` / `housecanbebuildon`
 * flags class it. Objects come from each placement's `LogicWalkBlockArea` cells (body) and its
 * `LogicBuildBlockArea`-only cells (margin), at the full state's areas whatever the placement's level.
 *
 * The map's ground lattice gives each node's kind: land where a touching triangle is walkable, water
 * where every touching triangle is an `isWater` row, void otherwise. Ships sail the water kind
 * (`TerrainGraph.isWater`); land-only vertex tints and landscape ground rules read the land kind. It
 * gives the edges a walker or a ship may step along as well, the original's `lmtw` lane replayed.
 */

/** A structural view of the IR lanes the join reads (`ContentIr` satisfies it), so the join is testable
 *  against tiny synthetic fixtures instead of full schema rows. */
export interface CollisionIrView {
  readonly gfxPatterns?:
    | readonly { readonly editName?: string | undefined; readonly logicType: number }[]
    | undefined;
  readonly trianglePatternTypes?:
    | readonly {
        readonly type: number;
        readonly humanCanWalkOn?: boolean | undefined;
        readonly houseCanBeBuildOn?: boolean | undefined;
        readonly bioCanPlantOn?: boolean | undefined;
      }[]
    | undefined;
  readonly landscapeGfx?:
    | readonly {
        readonly editName?: string | undefined;
        readonly editGroups?: readonly string[] | undefined;
        readonly walkBlockAreas?: readonly Readonly<LandscapeBlockArea>[] | undefined;
        readonly buildBlockAreas?: readonly Readonly<LandscapeBlockArea>[] | undefined;
      }[]
    | undefined;
}

/** A node's edge mask with no direction open. */
const NO_EDGES = 0;

/** The map the collision is built from; without objects it holds the ground classes alone. */
export type CollisionMap = Omit<TerrainMapFile, 'objects'> & { readonly objects?: TerrainObjects };

/** logicType → terrain class from the extracted `trianglepatterntypes.cif` flags. */
function groundClassTable(ir: CollisionIrView): ReadonlyMap<number, number> {
  const table = new Map<number, number>();
  // The map frame and void filler: the one logicType with no row (named approximation).
  table.set(LOGIC_TYPE_NONE, TERRAIN_IMPASSABLE);
  for (const t of ir.trianglePatternTypes ?? []) {
    if (t.humanCanWalkOn !== true) table.set(t.type, TERRAIN_IMPASSABLE);
    else if (t.houseCanBeBuildOn !== true) table.set(t.type, TERRAIN_MARGIN);
    // Walk + build but no `biocanplanton`: everything works there except the plough.
    else if (t.bioCanPlantOn !== true) table.set(t.type, TERRAIN_BARREN);
    // walk + build + plant → open: no entry (the grid default).
  }
  return table;
}

/** One object's blocking cells: `body` blocks walking and building, `margin` blocks building alone. */
interface ObjectFootprint {
  readonly body: readonly Readonly<FootprintCell>[];
  readonly margin: readonly Readonly<FootprintCell>[];
}

/** `EditName` → footprint for every object that blocks something. */
function objectFootprints(
  rows: NonNullable<CollisionIrView['landscapeGfx']>,
): ReadonlyMap<string, ObjectFootprint> {
  const key = (c: Readonly<FootprintCell>): string => `${c.dx},${c.dy}`;
  const out = new Map<string, ObjectFootprint>();
  for (const g of rows) {
    if (g.editName === undefined) continue;
    const body = fullStateBlockAreaCells(g.walkBlockAreas);
    const build = fullStateBlockAreaCells(g.buildBlockAreas);
    if (body.length === 0 && build.length === 0) continue; // pure decor (flowers, waves) never blocks
    // The build area minus the body: the two areas overlap, and a body cell must not be downgraded.
    const claimed = new Set(body.map(key));
    const margin: FootprintCell[] = [];
    for (const cell of build) {
      const k = key(cell);
      if (claimed.has(k)) continue;
      claimed.add(k);
      margin.push(cell);
    }
    out.set(g.editName, { body, margin });
  }
  return out;
}

/**
 * The two triangle classes joined into the cell's class: it walks unless both triangles refuse, and
 * builds or sows only on the worse of the two. Walking is then settled per node by the map's ground
 * lattice; building and sowing stay at cell resolution, where the original's per-node rule is not
 * verified.
 */
function joinTriangleClasses(a: number, b: number): number {
  if (a === TERRAIN_IMPASSABLE && b === TERRAIN_IMPASSABLE) return TERRAIN_IMPASSABLE;
  if (a === TERRAIN_IMPASSABLE || b === TERRAIN_IMPASSABLE) return TERRAIN_MARGIN;
  if (a === TERRAIN_MARGIN || b === TERRAIN_MARGIN) return TERRAIN_MARGIN;
  if (a === TERRAIN_BARREN || b === TERRAIN_BARREN) return TERRAIN_BARREN;
  return TERRAIN_OPEN;
}

/**
 * Resolve a map's collision grid at half-cell resolution (the sim's `2W×2H` navigation lattice). Ground
 * walks and floods per node and is stepped along the edges of the map's ground lattice; its build and
 * sow classes are per-cell (the cell's two triangles) and stamp their 2×2 node block. Object block
 * areas are stamped at their native half-cell anchors and offsets.
 */
export function buildCollisionTerrain(map: CollisionMap, ir: CollisionIrView): TerrainMap {
  const { width, height } = map;
  const nodeW = width * HALF_CELLS_PER_CELL;
  const nodeH = height * HALF_CELLS_PER_CELL;
  // A mutable lane the ground and object stamps write into.
  const typeIds = new Array<number>(nodeW * nodeH);
  writeGroundClasses(typeIds, map, ir, { minHx: 0, maxHx: nodeW - 1, minHy: 0, maxHy: nodeH - 1 });

  if (map.objects !== undefined && ir.landscapeGfx !== undefined) {
    const gfxByName = objectFootprints(ir.landscapeGfx);
    const stamp = (cx: number, cy: number, cls: number): void => {
      if (cx < 0 || cy < 0 || cx >= nodeW || cy >= nodeH) return;
      const i = cy * nodeW + cx;
      const current = typeIds[i];
      // Severity order: body > impassable ground > margin > barren > open. A margin never downgrades
      // a cell - but it does override barren (an object's build ring blocks building on sand too).
      if (cls === TERRAIN_BLOCKED) typeIds[i] = TERRAIN_BLOCKED;
      else if (current === TERRAIN_OPEN || current === TERRAIN_BARREN) typeIds[i] = cls;
    };
    const { types, placements } = map.objects;
    forEachPlacement(placements, (hx, hy, typeIndex) => {
      const name = types[typeIndex];
      const gfx = name !== undefined ? gfxByName.get(name) : undefined;
      if (gfx === undefined) return;
      // The `emla` placement, the `lmlt` blocking lane and the `LogicWalkBlockArea` offsets all live on
      // the same 2W×2H grid (source basis: mapdat lane layout), stamped with the odd-row parity shift.
      for (const c of gfx.body) stamp(hx + footprintCellDx(hy, c), hy + c.dy, TERRAIN_BLOCKED);
      for (const c of gfx.margin) stamp(hx + footprintCellDx(hy, c), hy + c.dy, TERRAIN_MARGIN);
    });
  }
  return collisionOf(map, typeIds, Array.from(map.lattice.kinds));
}

/**
 * `previous`, the collision {@link buildCollisionTerrain} made of a map without objects whose ground,
 * lattice and roughness differ from `map`'s only on the nodes of `changed`, made again for `map`
 * without objects: equal to that function's, at a cost that follows `changed` but for copying lanes.
 */
export function patchedCollisionTerrain(
  previous: TerrainMap,
  map: Omit<CollisionMap, 'objects'>,
  ir: CollisionIrView,
  changed: NodeBox | null,
): TerrainMap {
  const typeIds = previous.typeIds.slice();
  const kinds = previous.groundKinds?.slice() ?? Array.from(map.lattice.kinds);
  if (changed !== null) {
    writeGroundClasses(typeIds, map, ir, changed);
    const nodeW = map.width * HALF_CELLS_PER_CELL;
    for (let hy = changed.minHy; hy <= changed.maxHy; hy++) {
      for (let i = hy * nodeW + changed.minHx; i <= hy * nodeW + changed.maxHx; i++)
        kinds[i] = map.lattice.kinds[i] ?? 0;
    }
  }
  return collisionOf(map, typeIds, kinds);
}

function collisionOf(map: CollisionMap, typeIds: number[], groundKinds: number[]): TerrainMap {
  return {
    resolution: 'half-cell',
    width: map.width * HALF_CELLS_PER_CELL,
    height: map.height * HALF_CELLS_PER_CELL,
    typeIds,
    elevation: map.elevation,
    ...(map.tints !== undefined ? { tints: map.tints } : {}),
    groundKinds,
    groundEdges: map.lattice.edges,
    waterContinents: map.continents,
    roughness: map.roughness,
    fishSwarms: map.fishSwarms,
    roads: map.roads,
  };
}

/**
 * Writes the ground class of each node of `box` into `typeIds`: its cell's two triangle classes
 * joined, and impassable where the lattice gives it no land or no edge.
 */
function writeGroundClasses(typeIds: number[], map: CollisionMap, ir: CollisionIrView, box: NodeBox): void {
  const { width, lattice } = map;
  const nodeW = width * HALF_CELLS_PER_CELL;
  const classes = patternClasses(map.ground.patterns, ir);
  const classOf = (dictIndex: number | undefined): number =>
    dictIndex === undefined ? TERRAIN_OPEN : (classes[dictIndex] ?? TERRAIN_OPEN);
  for (let hy = box.minHy; hy <= box.maxHy; hy++) {
    const row = Math.floor(hy / HALF_CELLS_PER_CELL) * width;
    for (let hx = box.minHx; hx <= box.maxHx; hx++) {
      const i = hy * nodeW + hx;
      // Land no edge leaves, the map frame's, is as closed to a walker as rock.
      if (lattice.kinds[i] !== GROUND_LAND || lattice.edges[i] === NO_EDGES) {
        typeIds[i] = TERRAIN_IMPASSABLE;
        continue;
      }
      const cell = row + Math.floor(hx / HALF_CELLS_PER_CELL);
      const joined =
        classes.length === 0
          ? TERRAIN_OPEN
          : joinTriangleClasses(classOf(map.ground.a[cell]), classOf(map.ground.b[cell]));
      // Walks, builds nothing.
      typeIds[i] = joined === TERRAIN_IMPASSABLE ? TERRAIN_MARGIN : joined;
    }
  }
}

/** The terrain class of each pattern of `patterns`, by its dictionary index; empty without the IR's
 *  patterns, where every cell is open. */
function patternClasses(patterns: readonly string[], ir: CollisionIrView): readonly number[] {
  if (ir.gfxPatterns === undefined) return [];
  const classTable = groundClassTable(ir);
  const logicTypeByName = new Map<string, number>();
  for (const p of ir.gfxPatterns) {
    if (p.editName !== undefined) logicTypeByName.set(p.editName, p.logicType);
  }
  return patterns.map((name) => {
    const logicType = logicTypeByName.get(name);
    return logicType === undefined ? TERRAIN_OPEN : (classTable.get(logicType) ?? TERRAIN_OPEN);
  });
}
