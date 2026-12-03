import type { NodeXY } from './tessellation.js';
import { cellNode } from './tessellation.js';
import { ALL_CORNERS, mixBits, PAIR_BY_CORNERS } from './transition-pairs.js';

/**
 * Where a road paints the ground. Original behavior: every ground triangle splits into four half-size
 * triangles over its three corner nodes and three edge-midpoint nodes, all half-cell lattice nodes. A
 * half triangle whose three nodes all carry a road paints the opaque `overlay road` ground pattern; one
 * with one or two road nodes paints the `overlay road 1` or `2` transition pair whose alpha is opaque at
 * exactly those corners. Each road node carries its own variant, which the original rolls at random when
 * the road is laid; here it is a hash of the node id.
 *
 * The original places an odd-row node half a node right of the even-row frame, so the midpoint of a
 * triangle's slanted edge is the odd-row node at the edge's left end column.
 */

/** The ground pattern a half triangle wholly on the game's own stone road paints (`GfxPattern`
 *  `EditName`). */
export const ROAD_GROUND_PATTERN = 'overlay road';

/** The two road transitions (`GfxPatternTransition` `EditName`) of the road whose ground pattern is
 *  `pattern`, its name with the variant's number after it; the per-node variant picks one. */
export function roadTransitionsOf(pattern: string): readonly [string, string] {
  return [`${pattern} 1`, `${pattern} 2`];
}

/** The stone road's two transitions. */
export const ROAD_TRANSITIONS = roadTransitionsOf(ROAD_GROUND_PATTERN);

/**
 * The road kinds of a content set besides the stone road: its ground patterns named as the stone
 * road's with a word after it (`overlay road earth`) whose two transitions it holds too, in `patterns`
 * order. A map names a road node's kind by such a pattern.
 */
export function roadKindsIn(patterns: readonly string[], transitions: ReadonlySet<string>): string[] {
  return patterns.filter(
    (name) =>
      name.startsWith(`${ROAD_GROUND_PATTERN} `) &&
      roadTransitionsOf(name).every((transition) => transitions.has(transition)),
  );
}

export type RoadVariant = 0 | 1;

/** A point inside a ground triangle as weights of its three corners, in the triangle's node order. */
export type Barycentric = readonly [number, number, number];

/** One half triangle: its nodes and corner weights in its pattern's point order (A: apex, SE, SW;
 *  B: left, E, SE). */
export interface HalfTriangle {
  readonly which: 'a' | 'b';
  readonly nodes: readonly [NodeXY, NodeXY, NodeXY];
  readonly weights: readonly [Barycentric, Barycentric, Barycentric];
}

/** What one half triangle paints: nothing, the whole road ground, or one transition pair; `node` is its
 *  first road corner in point order, whose road kind it paints. */
export type RoadPaint =
  | { readonly kind: 'none' }
  | { readonly kind: 'ground'; readonly node: number }
  | { readonly kind: 'edge'; readonly node: number; readonly variant: RoadVariant; readonly pair: number };

// Corner `i` of the ground triangle, and the midpoint of its edge from corner `i` to corner `j`.
const C0: Barycentric = [1, 0, 0];
const C1: Barycentric = [0, 1, 0];
const C2: Barycentric = [0, 0, 1];
const M01: Barycentric = [0.5, 0.5, 0];
const M02: Barycentric = [0.5, 0, 0.5];
const M12: Barycentric = [0, 0.5, 0.5];

/** The half triangles of cell `(col, row)`'s triangle A over apex P, SE corner Q and SW corner R. */
export function halfTrianglesA(col: number, row: number): readonly HalfTriangle[] {
  const [hx, hy] = cellNode(col, row);
  const p: NodeXY = [hx, hy];
  const q: NodeXY = [hx + 1, hy + 2];
  const r: NodeXY = [hx - 1, hy + 2];
  const pq: NodeXY = [hx, hy + 1];
  const pr: NodeXY = [hx - 1, hy + 1];
  const qr: NodeXY = [hx, hy + 2];
  return [
    { which: 'a', nodes: [p, pq, pr], weights: [C0, M01, M02] },
    { which: 'a', nodes: [pr, qr, r], weights: [M02, M12, C2] },
    { which: 'a', nodes: [pq, q, qr], weights: [M01, C1, M12] },
    { which: 'b', nodes: [pr, pq, qr], weights: [M02, M01, M12] },
  ];
}

/** The half triangles of cell `(col, row)`'s triangle B over left corner P, E corner S and SE corner Q. */
export function halfTrianglesB(col: number, row: number): readonly HalfTriangle[] {
  const [hx, hy] = cellNode(col, row);
  const p: NodeXY = [hx, hy];
  const s: NodeXY = [hx + 2, hy];
  const q: NodeXY = [hx + 1, hy + 2];
  const ps: NodeXY = [hx + 1, hy];
  const pq: NodeXY = [hx, hy + 1];
  const sq: NodeXY = [hx + 1, hy + 1];
  return [
    { which: 'b', nodes: [p, ps, pq], weights: [C0, M01, M02] },
    { which: 'b', nodes: [ps, s, sq], weights: [M01, C1, M12] },
    { which: 'b', nodes: [pq, sq, q], weights: [M02, M12, C2] },
    { which: 'a', nodes: [ps, sq, pq], weights: [M01, M12, M02] },
  ];
}

/** The six nodes a ground triangle's half triangles span, so a road node finds the triangles it
 *  paints. */
export function triangleRoadNodes(col: number, row: number, which: 'a' | 'b'): readonly NodeXY[] {
  const [hx, hy] = cellNode(col, row);
  return which === 'a'
    ? [
        [hx, hy],
        [hx + 1, hy + 2],
        [hx - 1, hy + 2],
        [hx, hy + 1],
        [hx - 1, hy + 1],
        [hx, hy + 2],
      ]
    : [
        [hx, hy],
        [hx + 2, hy],
        [hx + 1, hy + 2],
        [hx + 1, hy],
        [hx, hy + 1],
        [hx + 1, hy + 1],
      ];
}

/** The cells whose triangles a node can touch: its own row of cells and the one above, one column
 *  either side. A superset; {@link triangleRoadNodes} decides. */
export function cellsNearNode(hx: number, hy: number): readonly (readonly [number, number])[] {
  const out: (readonly [number, number])[] = [];
  const rowBelow = Math.floor(hy / 2);
  for (let row = rowBelow - 1; row <= rowBelow; row++) {
    const col = Math.floor((hx - (row & 1)) / 2);
    for (let c = col - 1; c <= col + 1; c++) out.push([c, row]);
  }
  return out;
}

/** A road node's variant: fixed per node, uncorrelated between neighbours. */
export function roadVariant(nodeId: number): RoadVariant {
  return (mixBits(nodeId) & 1) as RoadVariant;
}

/**
 * What `half` paints. `roadAt` answers the node's id when a road runs over it, else undefined. The
 * variant is the first road corner's in point order, as the original takes it.
 */
export function roadPaintOf(
  half: HalfTriangle,
  roadAt: (hx: number, hy: number) => number | undefined,
): RoadPaint {
  let mask = 0;
  let first: number | undefined;
  for (const [i, [hx, hy]] of half.nodes.entries()) {
    const id = roadAt(hx, hy);
    if (id === undefined) continue;
    mask |= 1 << i;
    first ??= id;
  }
  if (mask === 0 || first === undefined) return { kind: 'none' };
  if (mask === ALL_CORNERS) return { kind: 'ground', node: first };
  return {
    kind: 'edge',
    node: first,
    variant: roadVariant(first),
    pair: PAIR_BY_CORNERS[half.which][mask] ?? 0,
  };
}
