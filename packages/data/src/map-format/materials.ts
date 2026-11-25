import { TRIANGLE_A_NODES, TRIANGLE_B_NODES } from '../ground-lattice.js';
import { LOGIC_TYPE_NONE } from '../schema/landscape/objects.js';
import type { MapConversionView } from './conversion-view.js';
import type { GroundLanes } from './derive/ground.js';
import type { DecodedTerrain } from './terrain-lanes.js';

/**
 * The ground kinds (`GfxPatternPointType.name`, compared ignoring case) by priority, highest first:
 * where two kinds meet, the higher one's transition overlays the lower one's ground. No source file
 * holds an order. Observation on the content maps: a stored overlay's kind ranks above its triangle's
 * ground in all but 1,399 of 2.84 million overlays. A kind the list leaves out, today `Road` and
 * `House` through the materials `road all` and `house all`, which never occur as ground, ranks with
 * the materials of no kind, such as plaster and lava.
 */
const GROUND_KIND_PRIORITY = [
  'ice',
  'snow',
  'meadow MegaDark',
  'meadow',
  'meadow dark',
  'mountain',
  'swamp',
  'concrete',
  'DesertBrown d',
  'DesertBrown c',
  'DesertBrown b',
  'DesertBrown a',
  'DesertBrown',
  'mud',
  'sand',
  'water bright',
  'water',
] as const;
/** The rank of a material of no listed kind: below every kind. */
const UNLISTED_RANK = GROUND_KIND_PRIORITY.length;
/** The rank of void, the material of a pattern of no logic type: below everything. */
const VOID_RANK = UNLISTED_RANK + 1;
const KIND_RANK: ReadonlyMap<string, number> = new Map(
  GROUND_KIND_PRIORITY.map((kind, rank) => [kind.toLowerCase(), rank]),
);

/** The ground materials of a content set, by priority. */
export interface MaterialTable {
  /** `GfxPattern` edit group names, highest priority first, so a smaller index outranks a larger
   *  one; void is last. */
  readonly names: readonly string[];
  /** The index into `names` of the material of the pattern named `editName`; undefined for a name
   *  the content lacks or a pattern of no material. */
  materialOf(editName: string): number | undefined;
}

/**
 * The materials of `view`'s patterns and their priority. A pattern's material is its smallest edit
 * group: the one the fewest patterns list, the first listed on a tie. A material ranks as the
 * highest ground kind among its patterns. A pattern's kind is the point type whose pattern group is
 * one of its edit groups, ignoring case, the one of the smaller group when two are. Materials of no
 * listed kind rank below every kind, void (a material with a pattern of logic type 0) lowest, and
 * materials of the same rank in content order. A pattern of logic type 0 without an edit group is
 * void too; any other pattern without one has no material. Throws when no void pattern has a group.
 */
export function materialTable(view: Pick<MapConversionView, 'patterns' | 'pointTypes'>): MaterialTable {
  const groupSize = new Map<string, number>();
  const foldedGroupSize = new Map<string, number>();
  for (const { editGroups } of view.patterns) {
    for (const group of editGroups) {
      groupSize.set(group, (groupSize.get(group) ?? 0) + 1);
      const folded = group.toLowerCase();
      foldedGroupSize.set(folded, (foldedGroupSize.get(folded) ?? 0) + 1);
    }
  }
  const kindRank = (editGroups: readonly string[]): number => {
    const folded = new Set(editGroups.map((group) => group.toLowerCase()));
    let kind: { readonly name: string; readonly size: number } | undefined;
    for (const { name, patternGroup } of view.pointTypes) {
      const group = patternGroup.toLowerCase();
      const size = foldedGroupSize.get(group) ?? 0;
      if (folded.has(group) && (kind === undefined || size < kind.size)) kind = { name, size };
    }
    return KIND_RANK.get(kind?.name.toLowerCase() ?? '') ?? UNLISTED_RANK;
  };
  const kindRankOf = new Map<string, number>();
  const voids = new Set<string>();
  const materialByPattern = new Map<string, string>();
  const grouplessVoids = new Set<string>();
  for (const { editName, editGroups, logicType } of view.patterns) {
    let material: string | undefined;
    for (const group of editGroups) {
      if (material === undefined || (groupSize.get(group) ?? 0) < (groupSize.get(material) ?? 0))
        material = group;
    }
    if (material === undefined) {
      if (editName !== undefined && logicType === LOGIC_TYPE_NONE) grouplessVoids.add(editName);
      continue;
    }
    if (editName !== undefined) materialByPattern.set(editName, material);
    if (logicType === LOGIC_TYPE_NONE) voids.add(material);
    kindRankOf.set(material, Math.min(kindRankOf.get(material) ?? UNLISTED_RANK, kindRank(editGroups)));
  }
  if (voids.size === 0)
    throw new Error(`no ground pattern of logic type ${LOGIC_TYPE_NONE} has an edit group to name void by`);
  const rank = (material: string): number =>
    voids.has(material) ? VOID_RANK : (kindRankOf.get(material) ?? UNLISTED_RANK);
  // A stable sort: materials of one rank keep the order their first patterns have in the content.
  const names = [...kindRankOf.keys()].sort((a, b) => rank(a) - rank(b));
  const index = new Map(names.map((name, at) => [name, at]));
  const voidMaterial = names.length - 1;
  return {
    names,
    materialOf: (editName) => {
      const material = materialByPattern.get(editName);
      if (material !== undefined) return index.get(material);
      return grouplessVoids.has(editName) ? voidMaterial : undefined;
    },
  };
}

/** A map's ground with the size of its grid. */
export interface GroundPatterns extends GroundLanes {
  readonly width: number;
  readonly height: number;
}

/**
 * The material lane of `ground`: each cell's vertex takes the highest-priority material among the
 * up to six triangles that touch it, a pattern the content lacks counting as void. Its names are the
 * materials it uses, in `table` order. Observation on the content maps: a triangle that takes the
 * lowest-priority material of its three corners gets back its stored material in 99.68% of
 * triangles.
 */
export function inferMaterials(ground: GroundPatterns, table: MaterialTable): DecodedTerrain['materials'] {
  const { width, height } = ground;
  const voidMaterial = table.names.length - 1;
  const ofPattern = ground.patterns.map((name) => table.materialOf(name) ?? voidMaterial);
  const triangle = (lane: ArrayLike<number>, column: number, row: number): number =>
    column < 0 || column >= width
      ? voidMaterial
      : (ofPattern[lane[row * width + column] ?? 0] ?? voidMaterial);
  const best = new Uint16Array(width * height);
  const used = new Uint8Array(table.names.length);
  for (let row = 0; row < height; row++) {
    // In the row above, the cell `west` of this column has the vertex at the south-east corner of
    // both triangles, and the cell east of that one at the south-west corner of its triangle A.
    const west = -((row - 1) & 1);
    for (let column = 0; column < width; column++) {
      let material = Math.min(
        triangle(ground.a, column, row),
        triangle(ground.b, column, row),
        triangle(ground.b, column - 1, row),
      );
      if (row > 0) {
        const above = row - 1;
        material = Math.min(
          material,
          triangle(ground.a, column + west, above),
          triangle(ground.b, column + west, above),
          triangle(ground.a, column + west + 1, above),
        );
      }
      best[row * width + column] = material;
      used[material] = 1;
    }
  }
  const names: string[] = [];
  const remap = new Uint16Array(table.names.length);
  for (const [at, name] of table.names.entries()) {
    if (used[at] === 0) continue;
    remap[at] = names.length;
    names.push(name);
  }
  return { names, cells: best.map((material) => remap[material] ?? 0) };
}

/** Rows of the half-cell lattice per cell, and the reach of a triangle's nodes from its cell's centre
 *  node: two rows down and a node to either side, one more to the right. */
const NODE_ROWS_PER_CELL = 2;
const TRIANGLE_REACH_LEFT = 1;
const TRIANGLE_REACH_RIGHT = 2;

/**
 * The material node `(hx, hy)` of the half-cell lattice shows: the highest-priority material among the
 * triangles touching it, which for a cell's vertex is the one {@link inferMaterials} gives it. An index
 * into `table.names`; a triangle past the map or of a pattern the content lacks counts as void.
 */
export function nodeMaterial(ground: GroundPatterns, table: MaterialTable, hx: number, hy: number): number {
  const voidMaterial = table.names.length - 1;
  const { width, height } = ground;
  let best = voidMaterial;
  const lastRow = Math.floor(hy / NODE_ROWS_PER_CELL);
  for (let row = lastRow - 1; row <= lastRow; row++) {
    const dy = hy - NODE_ROWS_PER_CELL * row;
    const centre = row & 1;
    const firstColumn = Math.floor((hx - centre - TRIANGLE_REACH_RIGHT) / 2);
    const lastColumn = Math.ceil((hx - centre + TRIANGLE_REACH_LEFT) / 2);
    for (let column = firstColumn; column <= lastColumn; column++) {
      const dx = hx - (2 * column + centre);
      const inside = column >= 0 && column < width && row >= 0 && row < height;
      for (const [nodes, lane] of [
        [TRIANGLE_A_NODES, ground.a],
        [TRIANGLE_B_NODES, ground.b],
      ] as const) {
        if (!nodes.some(([x, y]) => x === dx && y === dy)) continue;
        const pattern = inside ? ground.patterns[lane[row * width + column] ?? -1] : undefined;
        const material = pattern === undefined ? voidMaterial : (table.materialOf(pattern) ?? voidMaterial);
        best = Math.min(best, material);
      }
    }
  }
  return best;
}
