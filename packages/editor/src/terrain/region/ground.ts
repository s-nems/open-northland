import { HALF_CELLS_PER_CELL, NEUTRAL_TINT } from '@open-northland/data';
import { NO_OVERLAY, overlayValue } from '@open-northland/map-format';
import { type CellBox, growBox, PAIR_BY_CORNERS } from '@open-northland/render/data';
import {
  type EditorTerrain,
  forEachRegionNode,
  holdsNode,
  IN_SET,
  interiorTriangle,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  NO_ROAD_KIND,
  NO_ROUGHNESS_EXCEPTION,
  OUT_OF_SET,
  placedBox,
  placedCell,
  placedNode,
  type Region,
  type RegionPlace,
  type RegionShape,
  regionNode,
  regionSteps,
  regionTriangleRank,
  regionVertex,
  stepsOfNode,
  type TerrainDictionary,
  type TerrainEdit,
  TRIANGLE_CORNERS,
  vertexIndexAt,
} from '../../model/index.js';
import type { GroundRules } from '../ground-rules.js';
import { cappedHeight } from '../height-stroke.js';
import { terrainUpkeep } from '../terrain-upkeep.js';
import { transitionBake } from '../transition-bake.js';
import {
  BARE_LAYER,
  LAYERS_PER_CELL,
  NO_KIND,
  OVERLAY_REACH,
  ruledLayer,
  ruledLayers,
  TRIANGLES,
  triangleKinds,
} from '../transition-rule.js';
import { triangleRankA, triangleRankB } from '../triangles.js';
import { backgroundLift, inBackground, type RegionBackground } from './background.js';

/** What a region's writes leave for the settle: the triangles whose pattern they baked anew, the cells
 *  whose triangles touch a vertex they wrote, and the rule's answers before over the cells those can
 *  reach, the copied triangles' answered as where they were copied. */
interface WrittenRegion {
  readonly rebaked: readonly {
    readonly column: number;
    readonly row: number;
    readonly triangle: 'a' | 'b';
  }[];
  readonly touched: CellBox;
  readonly reach: CellBox;
  readonly answers: Uint16Array;
}

/** Calls `visit` with each node of the map the region holds at `place`, a place it fits, its index and
 *  its steps. */
function forEachPlacedNode(
  terrain: EditorTerrain,
  shape: RegionShape,
  place: RegionPlace,
  visit: (node: number, u: number, v: number) => void,
): void {
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  forEachRegionNode(shape, (u, v) => {
    const { hx, hy } = placedNode(place, u, v);
    visit(hy * nodeWidth + hx, u, v);
  });
}

/** The index of each of the region's names in a dictionary of the terrain, appended where absent. */
function dictionaryOf(edit: TerrainEdit, dictionary: TerrainDictionary, names: readonly string[]) {
  const indexes: number[] = [];
  return (at: number): number => {
    let known = indexes[at];
    if (known === undefined) {
      known = edit.nameIndex(dictionary, names[at] ?? '');
      indexes[at] = known;
    }
    return known;
  };
}

/**
 * Takes the landscape objects off the nodes the region holds at `place`, as a move leaves its source;
 * the ground stays.
 */
export function clearRegionObjects(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  shape: RegionShape,
  place: RegionPlace,
): void {
  forEachPlacedNode(terrain, shape, place, (node) => {
    if (terrain.lanes.objectType[node] !== NO_OBJECT) edit.set('objectType', node, NO_OBJECT);
  });
}

/** Takes the shoals on the nodes the region holds at `place` off the terrain. */
export function clearRegionFish(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  shape: RegionShape,
  place: RegionPlace,
): void {
  for (let index = terrain.fish.length - 1; index >= 0; index--) {
    const shoal = terrain.fish[index];
    if (shoal !== undefined && holdsNode(shape, ...stepsOfNode(place, shoal.hx, shoal.hy)))
      edit.removeFish(index);
  }
}

/**
 * Writes `region` at `place` through `edit`, a map it fits: each vertex's ground, height, tint and
 * shade exception; each of its triangles with every corner in it, its pattern, the rule's tile where
 * it was tiled, and its overlays with their corners; the road and the roughness exceptions on its
 * nodes, and with `objects` its landscape objects and shoals in place of the map's. A cell with both
 * triangles in the region is hand-picked when either came from a hand-picked cell. A triangle that
 * reaches past the region takes its new material's pattern where its material changed, as a stroke
 * bakes it. It writes no unit. With `background` it leaves the map as it is on the region's background
 * vertices, the triangles between three of them and the nodes among them, and lifts what it writes by
 * how far the map stands above the region's background there, so the region sits on the ground it
 * lands on.
 */
export function writeRegion(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  rules: GroundRules,
  region: Region,
  place: RegionPlace,
  objects: boolean,
  background: RegionBackground | null = null,
): WrittenRegion {
  const { width, height, lanes, names } = terrain;
  const box = placedBox(region, place);
  const touched = growBox(box, 1, width, height);
  const reach = growBox(touched, OVERLAY_REACH, width, height);
  const kinds = names.patterns.map((name) => rules.transitions.kindOf(name));
  const answers = answersOf(terrain, kinds, reach, rules);
  const before = ranksIn(terrain, rules, touched);

  const material = dictionaryOf(edit, 'materials', region.names.materials);
  const pattern = dictionaryOf(edit, 'patterns', region.names.patterns);
  const record = dictionaryOf(edit, 'transitions', region.names.transitions);
  const put = (lane: Parameters<TerrainEdit['set']>[0], index: number, value: number): void => {
    if (lanes[lane][index] !== value) edit.set(lane, index, value);
  };
  /** The map's cell index of each region vertex. */
  const cellOf = new Uint32Array(region.columns * region.rows);
  for (let row = 0; row < region.rows; row++) {
    for (let column = 0; column < region.columns; column++) {
      const cell = placedCell(region, place, row, column);
      cellOf[row * region.columns + column] = cell.row * width + cell.column;
    }
  }
  const lift = background === null ? 0 : backgroundLift(terrain, region, place, background);
  const skipped = (at: number): boolean => background?.vertices[at] === IN_SET;
  for (let row = 0; row < region.rows; row++) {
    for (let column = 0; column < region.columns; column++) {
      const at = row * region.columns + column;
      if (skipped(at)) continue;
      const index = cellOf[at] ?? 0;
      put('materials', index, material(region.vertices.materials[at] ?? 0));
      const height = region.vertices.elevation[at] ?? 0;
      put('elevation', index, lift === 0 ? height : cappedHeight(height, height + lift));
      put('tints', index, region.vertices.tints[at] ?? NEUTRAL_TINT);
      put('shade', index, region.vertices.shade[at] ?? 0);
      // A mirror parts a cell's triangles: either keeps its cell picked, so no hand pick is lost.
      const picked =
        interiorTriangle(region, row, column, 'a') &&
        interiorTriangle(region, row, column, 'b') &&
        (region.a.picked[at] === IN_SET || region.b.picked[at] === IN_SET);
      put('picks', index, picked ? IN_SET : OUT_OF_SET);
    }
  }

  const ranks = names.materials.map((name) => rules.rankOf(name));
  const copiedRanks = region.names.materials.map((name) => rules.rankOf(name));
  const rebaked: { column: number; row: number; triangle: 'a' | 'b' }[] = [];
  const lanesOf = {
    a: { pattern: 'groundA', overlays: ['transitionsA1', 'transitionsA2'], rank: triangleRankA },
    b: { pattern: 'groundB', overlays: ['transitionsB1', 'transitionsB2'], rank: triangleRankB },
  } as const;
  for (let row = 0; row < region.rows; row++) {
    for (let column = 0; column < region.columns; column++) {
      const at = row * region.columns + column;
      const index = cellOf[at] ?? 0;
      const mapColumn = index % width;
      const mapRow = (index - mapColumn) / width;
      for (const triangle of ['a', 'b'] as const) {
        if (!interiorTriangle(region, row, column, triangle)) continue;
        const from = region[triangle];
        const into = lanesOf[triangle];
        if (background !== null) {
          const corners = cornersOf(region, row, column, triangle);
          if (corners.every(skipped)) continue;
          if (corners.some(skipped)) {
            // A hand pick of the map's own cell would keep overlays laid for the ground it had.
            if (skipped(at)) put('picks', index, OUT_OF_SET);
            // Its background corners keep the map's ground: where that makes it another material than
            // it was copied with, it bakes as a stroke bakes it, and the rule lays its overlays.
            const rank = into.rank(lanes.materials, ranks, width, height, mapColumn, mapRow);
            if (rank !== regionTriangleRank(region, copiedRanks, row, column, triangle)) {
              put(into.pattern, index, edit.nameIndex('patterns', rules.patternAt(rank, mapColumn, mapRow)));
              rebaked.push({ column: mapColumn, row: mapRow, triangle });
              continue;
            }
          }
        }
        let value: number;
        if (from.tiled[at] === IN_SET) {
          const rank = into.rank(lanes.materials, ranks, width, height, mapColumn, mapRow);
          const tile = rules.patternAt(rank, mapColumn, mapRow);
          value = edit.nameIndex('patterns', tile);
          if (tile !== region.names.patterns[from.pattern[at] ?? 0])
            rebaked.push({ column: mapColumn, row: mapRow, triangle });
        } else value = pattern(from.pattern[at] ?? 0);
        put(into.pattern, index, value);
        for (const [layer, lane] of into.overlays.entries()) {
          const copiedLayer = from.layers[layer];
          const recordAt = copiedLayer?.record[at] ?? 0;
          const corners = copiedLayer?.corners[at] ?? 0;
          const pair = PAIR_BY_CORNERS[triangle][corners] ?? -1;
          put(
            lane,
            index,
            recordAt === 0 || pair < 0 ? NO_OVERLAY : overlayValue(record(recordAt - 1), pair),
          );
          if (copiedLayer === undefined) continue;
          const answer =
            (copiedLayer.ruledCorners[at] ?? 0) === 0
              ? BARE_LAYER
              : ruledLayer(copiedLayer.ruledKind[at] ?? 0, copiedLayer.ruledCorners[at] ?? 0);
          const slot = slotIn(reach, mapColumn, mapRow) + (triangle === 'a' ? 0 : 1) + layer * TRIANGLES;
          answers[slot] = answer;
        }
      }
    }
  }
  // A triangle reaching past the region bakes as a stroke does: its pattern changes with its material.
  const touchedColumns = touched.maxCol - touched.minCol + 1;
  forEachCell(touched, (column, row) => {
    const cell = row * width + column;
    const at = regionSlot(region, place, column, row);
    for (const triangle of ['a', 'b'] as const) {
      if (at !== null && interiorTriangle(region, at.row, at.column, triangle)) continue;
      const into = lanesOf[triangle];
      const rank = into.rank(lanes.materials, ranks, width, height, column, row);
      if (rank === before[triangle][(row - touched.minRow) * touchedColumns + column - touched.minCol])
        continue;
      put(into.pattern, cell, edit.nameIndex('patterns', rules.patternAt(rank, column, row)));
      rebaked.push({ column, row, triangle });
    }
  });
  writeNodes(terrain, edit, region, place, objects, background);
  if (objects) writeFish(terrain, edit, region, place, background);
  return { rebaked, touched, reach, answers };
}

/** The vertices of triangle `triangle` of the cell of `row` and `column`, a triangle inside the region. */
function cornersOf(region: Region, row: number, column: number, triangle: 'a' | 'b'): number[] {
  const [u, v] = regionVertex(region, row, column);
  return TRIANGLE_CORNERS[triangle].map(([du, dv]) => vertexIndexAt(region, u + du, v + dv));
}

/** The region's shoals in place of the map's on its nodes at `place`, those of `background` left as
 *  they are; a shoal the map holds there already, on its node with its count, keeps its place in the
 *  list. */
function writeFish(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  region: Region,
  place: RegionPlace,
  background: RegionBackground | null,
): void {
  const key = (hx: number, hy: number, count: number) => `${hx} ${hy} ${count}`;
  const wanted = new Map<string, number>();
  for (const shoal of region.fish) {
    const { hx, hy } = placedNode(place, ...regionSteps(region, shoal.at));
    const at = key(hx, hy, shoal.count);
    wanted.set(at, (wanted.get(at) ?? 0) + 1);
  }
  for (let index = terrain.fish.length - 1; index >= 0; index--) {
    const shoal = terrain.fish[index];
    if (shoal === undefined) continue;
    const steps = stepsOfNode(place, shoal.hx, shoal.hy);
    if (!holdsNode(region, ...steps)) continue;
    if (background !== null && inBackground(region, background, ...steps)) continue;
    const at = key(shoal.hx, shoal.hy, shoal.count);
    const left = wanted.get(at) ?? 0;
    if (left > 0) wanted.set(at, left - 1);
    else edit.removeFish(index);
  }
  for (const shoal of region.fish) {
    const { hx, hy } = placedNode(place, ...regionSteps(region, shoal.at));
    const at = key(hx, hy, shoal.count);
    const left = wanted.get(at) ?? 0;
    if (left === 0) continue;
    wanted.set(at, left - 1);
    edit.addFish({ hx, hy, count: shoal.count });
  }
}

/** The road and its kinds, the roughness exceptions and, with `objects`, the landscape objects of
 *  `region` on the nodes it holds at `place`, in place of the map's there; none on a node of
 *  `background`. */
function writeNodes(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  region: Region,
  place: RegionPlace,
  objects: boolean,
  background: RegionBackground | null,
): void {
  const { lanes } = terrain;
  const kind = dictionaryOf(edit, 'objects', region.names.objects);
  const roadKind = dictionaryOf(edit, 'roadKinds', region.names.roadKinds);
  const roads = new Set(region.nodes.roads);
  const { roadKinds } = region.nodes;
  const roadKindAt = new Map([...roadKinds.at].map((at, index) => [at, roadKinds.kind[index] ?? 0]));
  const { roughness } = region.nodes;
  const rough = new Map([...roughness.at].map((at, index) => [at, roughness.values[index] ?? 0]));
  const things = new Map([...region.nodes.objects.at].map((at, index) => [at, index]));
  const put = (lane: Parameters<TerrainEdit['set']>[0], node: number, value: number): void => {
    if (lanes[lane][node] !== value) edit.set(lane, node, value);
  };
  forEachPlacedNode(terrain, region, place, (node, u, v) => {
    if (background !== null && inBackground(region, background, u, v)) return;
    const at = regionNode(region, u, v);
    put('roads', node, roads.has(at) ? IN_SET : OUT_OF_SET);
    const ofKind = roadKindAt.get(at);
    put('roadKind', node, ofKind === undefined ? NO_ROAD_KIND : roadKind(ofKind));
    put('roughness', node, rough.get(at) ?? NO_ROUGHNESS_EXCEPTION);
    if (!objects) return;
    const thing = things.get(at);
    if (thing === undefined) {
      put('objectType', node, NO_OBJECT);
      return;
    }
    put('objectType', node, kind(region.nodes.objects.type[thing] ?? 0));
    put('objectLevel', node, region.nodes.objects.level[thing] ?? 0);
    put('objectOwner', node, region.nodes.objects.owner[thing] ?? NO_OWNER);
    put('objectChest', node, region.nodes.objects.chest[thing] ?? NO_CHEST);
    put('objectTint', node, region.nodes.objects.tint[thing] ?? NEUTRAL_TINT);
    put('objectInfinite', node, region.nodes.objects.infinite[thing] ?? 0);
  });
}

/** The region's vertex on the map's cell `(column, row)` at `place`, or null where none lands. */
function regionSlot(
  region: Region,
  place: RegionPlace,
  column: number,
  row: number,
): { readonly row: number; readonly column: number } | null {
  const [u, v] = stepsOfNode(place, HALF_CELLS_PER_CELL * column + (row & 1), HALF_CELLS_PER_CELL * row);
  const index = vertexIndexAt(region, u, v);
  return index < 0 ? null : { row: Math.floor(index / region.columns), column: index % region.columns };
}

function forEachCell(box: CellBox, visit: (column: number, row: number) => void): void {
  for (let row = box.minRow; row <= box.maxRow; row++)
    for (let column = box.minCol; column <= box.maxCol; column++) visit(column, row);
}

/** The first answer slot of the cell `(column, row)` in answers over `box`. */
const slotIn = (box: CellBox, column: number, row: number): number =>
  ((row - box.minRow) * (box.maxCol - box.minCol + 1) + column - box.minCol) * LAYERS_PER_CELL;

/** The transition rule's answers over the cells of `box` as the terrain stands. */
function answersOf(
  terrain: EditorTerrain,
  kinds: readonly number[],
  box: CellBox,
  rules: GroundRules,
): Uint16Array {
  const { width, height, lanes } = terrain;
  const kindOf = (pattern: number): number => kinds[pattern] ?? NO_KIND;
  return ruledLayers(
    width,
    height,
    triangleKinds(
      width,
      growBox(box, OVERLAY_REACH, width, height),
      (cell) => kindOf(lanes.groundA[cell] ?? 0),
      (cell) => kindOf(lanes.groundB[cell] ?? 0),
    ),
    box,
    rules.transitions.drawn,
  );
}

/** The rank of each triangle of `box` as the terrain stands, row-major over the box. */
function ranksIn(terrain: EditorTerrain, rules: GroundRules, box: CellBox) {
  const { width, height, lanes, names } = terrain;
  const ranks = names.materials.map((name) => rules.rankOf(name));
  const size = (box.maxCol - box.minCol + 1) * (box.maxRow - box.minRow + 1);
  const a = new Uint16Array(size);
  const b = new Uint16Array(size);
  let at = 0;
  forEachCell(box, (column, row) => {
    a[at] = triangleRankA(lanes.materials, ranks, width, height, column, row);
    b[at++] = triangleRankB(lanes.materials, ranks, width, height, column, row);
  });
  return { a, b };
}

/**
 * Settles what `writeRegion` wrote, through `edit`, a second edit of the terrain: every exception the writes
 * can reach stays only where its rule does not give its value, and the overlays of the cells they reach take
 * the rule's where it answers otherwise than before: a copied triangle against where it was copied, any other
 * against the map before. A hand-picked cell keeps its overlays.
 */
export function settleRegion(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  rules: GroundRules,
  written: WrittenRegion,
): void {
  const upkeep = terrainUpkeep(terrain, edit, rules, { protectHandPicked: true });
  for (const { column, row, triangle } of written.rebaked) upkeep.patternChanged(column, row, triangle);
  upkeep.groundChanged(written.touched);
  upkeep.elevationChanged(written.touched);
  transitionBake(terrain, edit, rules.transitions).rewriteFrom(written.reach, written.answers);
  upkeep.settle();
}
