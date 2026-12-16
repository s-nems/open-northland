import {
  type FootprintCell,
  footprintCellDx,
  fullStateBlockAreaCells,
  GROUND_LAND,
  HALF_CELLS_PER_CELL,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
  type LandscapeBlockArea,
  LOGIC_TYPE_NONE,
  type NodeBox,
  oppositeHexEdge,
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
 * `LogicBuildBlockArea`-only cells (margin), at the full state's areas whatever the placement's level;
 * a bridge's build cells enclosed by its parapet outline are its walkable deck instead.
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

/** The `[GfxLandscape]` edit group holding the original's bridges. */
const BRIDGE_GROUP = 'misc_bridges';

/** The bridges the original files outside `misc_bridges`, by lower-cased `EditName`. The ice bridge
 *  ships in the dungeon's `xMissionCD_ice wall` group beside the ice walls, so its name is the only
 *  marker that separates it from them. */
const BRIDGE_NAMES: ReadonlySet<string> = new Set(['ice bridge']);

/** Whether a record is a bridge: a `misc_bridges` group member, or one of the named bridges the
 *  content files elsewhere. The lane ships mixed-case group names, so the group matches
 *  case-insensitively. Exported so the real-content invariants check the same records the world
 *  stamps. */
export function isBridgeRecord(record: {
  readonly editName?: string | undefined;
  readonly editGroups?: readonly string[] | undefined;
}): boolean {
  const name = record.editName?.trim().toLowerCase();
  if (name !== undefined && BRIDGE_NAMES.has(name)) return true;
  return record.editGroups?.some((group) => group.toLowerCase() === BRIDGE_GROUP) === true;
}

/** Whether `objects` lists a bridge among its types, placed or not: the base grid of such a map follows
 *  its objects, since a deck stamps walkable ground. */
export function listsBridge(objects: TerrainObjects, ir: CollisionIrView): boolean {
  const listed = new Set(objects.types);
  return (
    ir.landscapeGfx?.some(
      (record) => record.editName !== undefined && listed.has(record.editName) && isBridgeRecord(record),
    ) === true
  );
}

/** Which placed objects stamp the base grid: every one, or only a bridge deck. The world's dynamic
 *  landscape overlay owns the other objects' walk and build blocks; a deck is different because it
 *  adds walkability over ground that is open water. */
export type CollisionObjectBlocks = 'all' | 'bridgeDecks';

export interface CollisionOptions {
  readonly objectBlocks?: CollisionObjectBlocks | undefined;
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

/** One object's blocking cells: `body` blocks walking and building, `margin` blocks building alone. A
 *  bridge's deck is in neither. */
interface ObjectFootprint {
  readonly body: readonly Readonly<FootprintCell>[];
  readonly margin: readonly Readonly<FootprintCell>[];
}

/** A footprint cell's identity, for set membership over the authored offsets. */
function cellKey(c: Readonly<FootprintCell>): string {
  return `${c.dx},${c.dy}`;
}

/**
 * A bridge's deck: the build-blocking cells enclosed by its parapet outline. The build block also
 * covers the piers and abutment stonework outside the parapets, and those cells sit over the water
 * beside the bridge; walking them would let a settler leave the deck. The parapets themselves are
 * walk-blocking cells and never form the deck.
 *
 * The outline is read in the authored even-row frame the offsets use, with odd rows lifted half a
 * node +x the way the hex lattice staggers them. A convex hull closes the bridge's two open ends, so
 * the deck reaches the banks. Only the largest enclosed group is kept: the block areas leave a few
 * one- or two-cell pockets inside the hull that are not part of the crossing. Exported so the
 * real-content invariants check the join the world itself stamps.
 */
export function bridgeDeckCells(
  walk: readonly Readonly<FootprintCell>[],
  build: readonly Readonly<FootprintCell>[],
): FootprintCell[] {
  if (walk.length < 3) return [];
  /** The authored offset in the even-row frame the hex lattice draws: odd rows sit half a node +x. */
  const latticeX = (c: Readonly<FootprintCell>): number => 2 * c.dx + (c.dy & 1);
  const points = walk.map((c) => [latticeX(c), c.dy] as const);
  const hull = convexHull(points);
  if (hull.length < 3) return [];
  const walkKeys = new Set(walk.map(cellKey));
  /** Whether any part of the cell's footprint reaches the outline's inside, not just its centre: an
   *  end cell straddles the chamfer the rail tips make, and it is still deck. */
  const enclosed = (c: Readonly<FootprintCell>): boolean => {
    const x = latticeX(c);
    return (
      insideHull(hull, x, c.dy) ||
      insideHull(hull, x - 1, c.dy - 0.5) ||
      insideHull(hull, x + 1, c.dy - 0.5) ||
      insideHull(hull, x - 1, c.dy + 0.5) ||
      insideHull(hull, x + 1, c.dy + 0.5)
    );
  };
  return largestGroup(build.filter((c) => !walkKeys.has(cellKey(c)) && enclosed(c)));
}

/** A point on the authored even-row lattice, `[2 * dx + (dy & 1), dy]`. */
type HullPoint = readonly [number, number];

/** The cells of a convex hull in monotone-chain order, collinear runs dropped. */
function convexHull(points: readonly HullPoint[]): HullPoint[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lower = hullChain(sorted);
  const upper = hullChain([...sorted].reverse());
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** One monotone chain: a point that does not turn left past the chain's last edge replaces it. */
function hullChain(sorted: readonly HullPoint[]): HullPoint[] {
  const chain: HullPoint[] = [];
  for (const p of sorted) {
    while (chain.length >= 2 && !turnsLeft(chain[chain.length - 2], chain[chain.length - 1], p)) chain.pop();
    chain.push(p);
  }
  return chain;
}

/** Whether going `o → a → b` turns left; true for a chain too short to have an edge yet. */
function turnsLeft(o: HullPoint | undefined, a: HullPoint | undefined, b: HullPoint): boolean {
  if (o === undefined || a === undefined) return true;
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]) > 0;
}

/** Whether `(x, y)` lies inside or on a convex hull, whatever its winding. */
function insideHull(hull: readonly HullPoint[], x: number, y: number): boolean {
  let east = false;
  let west = false;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    if (a === undefined || b === undefined) continue;
    const side = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (side > 0) east = true;
    else if (side < 0) west = true;
    if (east && west) return false;
  }
  return true;
}

/** The largest group of cells joined along the hex lattice's six edges; the deck's main crossing. */
function largestGroup(cells: readonly Readonly<FootprintCell>[]): FootprintCell[] {
  const byKey = new Map<string, Readonly<FootprintCell>>(cells.map((c) => [cellKey(c), c]));
  const seen = new Set<string>();
  let best: FootprintCell[] = [];
  for (const start of cells) {
    const startKey = cellKey(start);
    if (seen.has(startKey)) continue;
    const group: FootprintCell[] = [];
    const queue = [start];
    seen.add(startKey);
    while (queue.length > 0) {
      const cell = queue.pop();
      if (cell === undefined) break;
      group.push(cell);
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const x = hexEdgeNeighbourX(cell.dx, cell.dy, edge);
        const y = hexEdgeNeighbourY(cell.dy, edge);
        const key = `${x},${y}`;
        const next = byKey.get(key);
        if (next === undefined || seen.has(key)) continue;
        seen.add(key);
        queue.push(next);
      }
    }
    if (group.length > best.length) best = group;
  }
  return best;
}

/** `EditName` → footprint for every object that blocks something. */
function objectFootprints(
  rows: NonNullable<CollisionIrView['landscapeGfx']>,
): ReadonlyMap<string, ObjectFootprint> {
  const out = new Map<string, ObjectFootprint>();
  for (const g of rows) {
    if (g.editName === undefined) continue;
    const body = fullStateBlockAreaCells(g.walkBlockAreas);
    const build = fullStateBlockAreaCells(g.buildBlockAreas);
    if (body.length === 0 && build.length === 0) continue; // pure decor (flowers, waves) never blocks
    // The build area minus the body: the two areas overlap, and a body cell must not be downgraded.
    // A bridge's build block also covers the piers and abutments outside its parapets, so only the
    // cells enclosed by the parapet outline are its deck; the rest stays a build-only ring.
    const deck = isBridgeRecord(g) ? bridgeDeckCells(body, build) : [];
    const deckKeys = new Set(deck.map(cellKey));
    const claimed = new Set(body.map(cellKey));
    const margin: FootprintCell[] = [];
    for (const cell of build) {
      const k = cellKey(cell);
      if (claimed.has(k) || deckKeys.has(k)) continue;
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
 *
 * A bridge is what can make ground walkable: its build cells enclosed by its parapet outline are its
 * deck, and they stamp `TERRAIN_MARGIN` even over open water. The piers and abutment stonework
 * outside the parapets stay unbuildable and, over water, unwalkable, so a deck never widens into the
 * water beside it. The deck's nodes are joined by open edges to every neighbouring
 * walkable node, so map authors need no land painted under a crossing. They also carry the
 * `noRoadsOrWalls` lane: the crossing is the bridge itself and takes no road or palisade on top.
 */
export function buildCollisionTerrain(
  map: CollisionMap,
  ir: CollisionIrView,
  options: CollisionOptions = {},
): TerrainMap {
  const { width, height } = map;
  const nodeW = width * HALF_CELLS_PER_CELL;
  const nodeH = height * HALF_CELLS_PER_CELL;
  const objectBlocks = options.objectBlocks ?? 'all';
  // A mutable lane the ground and object stamps write into.
  const typeIds = new Array<number>(nodeW * nodeH);
  writeGroundClasses(typeIds, map, ir, { minHx: 0, maxHx: nodeW - 1, minHy: 0, maxHy: nodeH - 1 });

  if (objectBlocks === 'all' && map.objects !== undefined && ir.landscapeGfx !== undefined) {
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
  return deckedCollision(map, typeIds, map.lattice.kinds, bridgeDeckNodes(map, ir));
}

/**
 * `previous`, the collision {@link buildCollisionTerrain} made with only the bridge decks of a map
 * whose ground, lattice and roughness differ from `map`'s only on the nodes of `changed` and whose
 * objects are `map`'s, made again for `map`: equal to that function's, at a cost that follows `changed`
 * and the placed bridges but for copying lanes.
 */
export function patchedCollisionTerrain(
  previous: TerrainMap,
  map: CollisionMap,
  ir: CollisionIrView,
  changed: NodeBox | null,
): TerrainMap {
  const typeIds = previous.typeIds.slice();
  const kinds = new Uint8Array(previous.groundKinds ?? map.lattice.kinds);
  if (changed !== null) {
    writeGroundClasses(typeIds, map, ir, changed);
    const nodeW = map.width * HALF_CELLS_PER_CELL;
    for (let hy = changed.minHy; hy <= changed.maxHy; hy++) {
      for (let i = hy * nodeW + changed.minHx; i <= hy * nodeW + changed.maxHx; i++)
        kinds[i] = map.lattice.kinds[i] ?? 0;
    }
  }
  return deckedCollision(map, typeIds, kinds, bridgeDeckNodes(map, ir));
}

/** The nodes the decks of `map`'s placed bridges cover, row-major; empty for a map without a bridge. */
function bridgeDeckNodes(map: CollisionMap, ir: CollisionIrView): ReadonlySet<number> {
  const nodes = new Set<number>();
  if (map.objects === undefined || ir.landscapeGfx === undefined) return nodes;
  const { types, placements } = map.objects;
  const placed = new Set(types);
  const decks = new Map<string, readonly Readonly<FootprintCell>[]>();
  for (const g of ir.landscapeGfx) {
    if (g.editName === undefined || !placed.has(g.editName) || !isBridgeRecord(g)) continue;
    decks.set(
      g.editName,
      bridgeDeckCells(fullStateBlockAreaCells(g.walkBlockAreas), fullStateBlockAreaCells(g.buildBlockAreas)),
    );
  }
  if (decks.size === 0) return nodes;
  const nodeW = map.width * HALF_CELLS_PER_CELL;
  const nodeH = map.height * HALF_CELLS_PER_CELL;
  const deckOfType = types.map((name) => decks.get(name));
  forEachPlacement(placements, (hx, hy, typeIndex) => {
    for (const c of deckOfType[typeIndex] ?? []) {
      const x = hx + footprintCellDx(hy, c);
      const y = hy + c.dy;
      if (x >= 0 && y >= 0 && x < nodeW && y < nodeH) nodes.add(y * nodeW + x);
    }
  });
  return nodes;
}

/**
 * The collision of `typeIds` and `groundKinds` with the bridge decks of `deckNodes` laid over them. A
 * deck is the crossing itself: it walks over any ground class, but an object's body always blocks it.
 * The lattice's ground edges are closed between land and water, so a deck over open water is an island
 * until its own nodes join every neighbouring walkable node.
 */
function deckedCollision(
  map: CollisionMap,
  typeIds: number[],
  groundKinds: ArrayLike<number>,
  deckNodes: ReadonlySet<number>,
): TerrainMap {
  if (deckNodes.size === 0) return collisionOf(map, typeIds, groundKinds);
  const nodeW = map.width * HALF_CELLS_PER_CELL;
  const nodeH = map.height * HALF_CELLS_PER_CELL;
  for (const node of deckNodes) if (typeIds[node] !== TERRAIN_BLOCKED) typeIds[node] = TERRAIN_MARGIN;
  const groundEdges = Uint8Array.from(map.lattice.edges);
  const walks = (node: number): boolean =>
    typeIds[node] !== TERRAIN_IMPASSABLE && typeIds[node] !== TERRAIN_BLOCKED;
  for (const node of deckNodes) {
    if (!walks(node)) continue;
    const hx = node % nodeW;
    const hy = (node - hx) / nodeW;
    for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
      const x = hexEdgeNeighbourX(hx, hy, edge);
      const y = hexEdgeNeighbourY(hy, edge);
      if (x < 0 || y < 0 || x >= nodeW || y >= nodeH) continue;
      const neighbour = y * nodeW + x;
      if (!walks(neighbour)) continue;
      groundEdges[node] = (groundEdges[node] ?? 0) | (1 << edge);
      groundEdges[neighbour] = (groundEdges[neighbour] ?? 0) | (1 << oppositeHexEdge(edge));
    }
  }
  const noRoadsOrWalls = new Uint8Array(nodeW * nodeH);
  for (const node of deckNodes) noRoadsOrWalls[node] = 1;
  return collisionOf(map, typeIds, groundKinds, groundEdges, noRoadsOrWalls);
}

function collisionOf(
  map: CollisionMap,
  typeIds: number[],
  groundKinds: ArrayLike<number>,
  groundEdges: Uint8Array = map.lattice.edges,
  noRoadsOrWalls: Uint8Array | undefined = undefined,
): TerrainMap {
  return {
    resolution: 'half-cell',
    width: map.width * HALF_CELLS_PER_CELL,
    height: map.height * HALF_CELLS_PER_CELL,
    typeIds,
    elevation: map.elevation,
    ...(map.tints !== undefined ? { tints: map.tints } : {}),
    groundKinds,
    groundEdges,
    ...(noRoadsOrWalls === undefined ? {} : { noRoadsOrWalls }),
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
