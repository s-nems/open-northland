import { LOGIC_TYPE_NONE, TRIANGLE_A_NODES, TRIANGLE_B_NODES } from '@open-northland/data';
import type { MapConversionView } from '../content/conversion-view.js';
import type { GroundLanes } from '../derive/ground.js';
import type { DecodedTerrain } from './decoded.js';

/**
 * The ground kinds (`GfxPatternPointType.name`, compared ignoring case) by priority, highest first:
 * where two kinds meet, the higher one's transition overlays the lower one's ground. No source file
 * holds an order. Observation on the content maps: a stored overlay's kind ranks above its triangle's
 * ground in all but 1,399 of 2.84 million overlays. A kind the list leaves out, today `Road` and
 * `House` through the materials `road all` and `house all`, which never occur as ground, ranks with
 * the materials of no kind, such as plaster. The data pack's own kinds (`moss` to `dirtySnow`) rank
 * just above the original kind whose ground their pages were matched to. `lava`, whose edge is the
 * pack's too, lies over water, so its crust shows on every ground below: a design choice, as the
 * original draws lava without an edge of its own.
 */
export const GROUND_KINDS: readonly string[] = [
  'ice',
  'dirtySnow',
  'snow',
  'meadow MegaDark',
  'moss',
  'meadow',
  'heath',
  'meadow dark',
  'ash',
  'mountain',
  'swamp',
  'crackedClay',
  'pebbles',
  'concrete',
  'DesertBrown d',
  'DesertBrown c',
  'DesertBrown b',
  'DesertBrown a',
  'DesertBrown',
  'tundra',
  'redEarth',
  'mud',
  'sand',
  'lava',
  'water bright',
  'water',
];
/** The rank of a material of no listed kind: below every kind. */
const UNLISTED_RANK = GROUND_KINDS.length;
/** The rank of void, the material of a pattern of no logic type: below everything. */
const VOID_RANK = UNLISTED_RANK + 1;
const KIND_RANK: ReadonlyMap<string, number> = new Map(
  GROUND_KINDS.map((kind, rank) => [kind.toLowerCase(), rank]),
);

/** The ground materials of a content set, by priority. */
export interface MaterialTable {
  /** `GfxPattern` edit group names, highest priority first, so a smaller index outranks a larger
   *  one; void is last. */
  readonly names: readonly string[];
  /** The index of void in `names`: the last. */
  readonly voidMaterial: number;
  /** The index into `names` of the material of the pattern named `editName`; undefined for a name
   *  the content lacks or a pattern of no material. */
  materialOf(editName: string): number | undefined;
  /** The index into {@link GROUND_KINDS} of the ground kind of the pattern named `editName`;
   *  undefined for a pattern of no listed kind and for a name the content lacks. */
  kindOf(editName: string): number | undefined;
}

/** The index into {@link GROUND_KINDS} of the kind named `name`, whatever its letter case; undefined
 *  for a name the list leaves out. */
export function groundKindNamed(name: string): number | undefined {
  return KIND_RANK.get(name.toLowerCase());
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
    return groundKindNamed(kind?.name ?? '') ?? UNLISTED_RANK;
  };
  const kindRankOf = new Map<string, number>();
  const kindByPattern = new Map<string, number>();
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
    const kind = kindRank(editGroups);
    if (editName !== undefined && kind !== UNLISTED_RANK) kindByPattern.set(editName, kind);
    kindRankOf.set(material, Math.min(kindRankOf.get(material) ?? UNLISTED_RANK, kind));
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
    voidMaterial,
    materialOf: (editName) => {
      const material = materialByPattern.get(editName);
      if (material !== undefined) return index.get(material);
      return grouplessVoids.has(editName) ? voidMaterial : undefined;
    },
    kindOf: (editName) => kindByPattern.get(editName),
  };
}

/** A map's ground with the size of its grid. */
export interface GroundPatterns extends GroundLanes {
  readonly width: number;
  readonly height: number;
}

/** Node rows per cell row, and the classes of node the same triangles touch alike: a node's row modulo
 *  four and its column's parity fix which corners and edge midpoints of a cell's triangles it can be. */
const NODE_ROWS_PER_CELL = 2;
const ROW_CLASSES = 4;
const COLUMN_CLASSES = 2;

/** A triangle touching a node: which of its cell's two, and the node's offset from the cell's centre
 *  node, an entry of `TRIANGLE_A_NODES` or `TRIANGLE_B_NODES`. */
interface TouchingTriangle {
  readonly lane: 'a' | 'b';
  readonly dx: number;
  readonly dy: number;
}

function nodeClass(hx: number, hy: number): number {
  const row = ((hy % ROW_CLASSES) + ROW_CLASSES) % ROW_CLASSES;
  return row * COLUMN_CLASSES + (((hx % COLUMN_CLASSES) + COLUMN_CLASSES) % COLUMN_CLASSES);
}

/** The triangles touching a node of each {@link nodeClass}, read off the triangles' node lists. */
const TOUCHING: readonly (readonly TouchingTriangle[])[] = Array.from(
  { length: ROW_CLASSES * COLUMN_CLASSES },
  (_, at) => {
    // A node of the class, far enough from the origin that no offset below turns it negative.
    const hy = ROW_CLASSES + Math.floor(at / COLUMN_CLASSES);
    const hx = COLUMN_CLASSES * ROW_CLASSES + (at % COLUMN_CLASSES);
    const touching: TouchingTriangle[] = [];
    for (const [lane, nodes] of [
      ['a', TRIANGLE_A_NODES],
      ['b', TRIANGLE_B_NODES],
    ] as const) {
      for (const [dx, dy] of nodes) {
        if ((hy - dy) % NODE_ROWS_PER_CELL !== 0) continue;
        const row = (hy - dy) / NODE_ROWS_PER_CELL;
        if ((hx - dx - (row & 1)) % 2 === 0) touching.push({ lane, dx, dy });
      }
    }
    return touching;
  },
);

/** The highest-priority material among the triangles touching node `(hx, hy)`, `ofPattern` giving each
 *  pattern's; a triangle past the map counts as void, the lowest. */
function bestMaterialAt(
  ground: GroundPatterns,
  ofPattern: readonly number[],
  voidMaterial: number,
  hx: number,
  hy: number,
): number {
  let best = voidMaterial;
  for (const { lane, dx, dy } of TOUCHING[nodeClass(hx, hy)] ?? []) {
    const row = (hy - dy) / NODE_ROWS_PER_CELL;
    const column = (hx - dx - (row & 1)) / 2;
    if (column < 0 || column >= ground.width || row < 0 || row >= ground.height) continue;
    const pattern = ground[lane][row * ground.width + column] ?? -1;
    best = Math.min(best, ofPattern[pattern] ?? voidMaterial);
  }
  return best;
}

/** Each of `ground`'s patterns' material, void for a pattern the content lacks. */
function patternMaterials(ground: GroundPatterns, table: MaterialTable): number[] {
  return ground.names.map((name) => table.materialOf(name) ?? table.voidMaterial);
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
  const { voidMaterial } = table;
  const ofPattern = patternMaterials(ground, table);
  const best = new Uint16Array(width * height);
  const used = new Uint8Array(table.names.length);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const material = bestMaterialAt(ground, ofPattern, voidMaterial, 2 * column + (row & 1), 2 * row);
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

/**
 * The material node `(hx, hy)` of the half-cell lattice shows: the highest-priority material among the
 * triangles touching it, as {@link inferMaterials} gives a cell's vertex. An index into `table.names`.
 */
export function nodeMaterial(ground: GroundPatterns, table: MaterialTable, hx: number, hy: number): number {
  return bestMaterialAt(ground, patternMaterials(ground, table), table.voidMaterial, hx, hy);
}
