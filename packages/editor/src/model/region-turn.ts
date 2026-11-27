import {
  emptyRegionLanes,
  interiorTriangle,
  type Region,
  type RegionShape,
  regionNode,
  regionSteps,
  regionVertex,
  vertexIndexAt,
} from './region.js';
import { IN_SET, NO_SHADE_EXCEPTION } from './terrain.js';

/** The vertex of row `row` and column `column` of a region. */
interface GridVertex {
  readonly row: number;
  readonly column: number;
}

/** The vertex a quarter turn clockwise takes the vertex `at` of `shape` to: its columns become rows. */
function turnedVertex(shape: RegionShape, at: number): GridVertex {
  const column = at % shape.columns;
  return { row: column, column: shape.rows - 1 - (at - column) / shape.columns };
}

/** The two vertices whose middle the node at steps `(u, v)` of `shape` is, one vertex twice for a
 *  vertex: along a row, or across between two rows. */
function endsOf(shape: RegionShape, u: number, v: number): readonly [number, number] {
  const own = vertexIndexAt(shape, u, v);
  if (own >= 0) return [own, own];
  const pairs = [
    [u - 2, v, u + 2, v],
    [u - 1, v - 1, u + 1, v + 1],
    [u + 1, v - 1, u - 1, v + 1],
  ] as const;
  for (const [u0, v0, u1, v1] of pairs) {
    const [first, second] = [vertexIndexAt(shape, u0, v0), vertexIndexAt(shape, u1, v1)];
    if (first >= 0 && second >= 0) return [first, second];
  }
  throw new Error(`region: no node of the region lies at ${u}, ${v}`);
}

/**
 * `region` turned a quarter clockwise: its grid of vertices turned, so its columns become rows and
 * each vertex keeps its ground, height and tint. Every node keeps what stands on it: a vertex at its
 * image, the middle of an edge at the middle of its ends' images, always a node of the turned grid, so
 * no two nodes meet and none is left out. The rows' half-cell shift does not turn: the shape stretches,
 * and no triangle keeps the corners it was copied with, so each is resampled, taking the rule's tile
 * and overlays where the region lands, and the hand picks, shade and roughness exceptions, made for
 * the triangles and slopes before, stay behind. It costs a pass over the cells and the things on the
 * nodes.
 */
export function quarterTurnedRegion(region: Region): Region {
  const shape: RegionShape = { columns: region.rows, rows: region.columns, shift: region.shift };
  const lanes = emptyRegionLanes(shape);
  const { vertices } = region;
  lanes.vertices.shade.fill(NO_SHADE_EXCEPTION);
  for (let at = 0; at < region.columns * region.rows; at++) {
    const { row, column } = turnedVertex(region, at);
    const to = row * shape.columns + column;
    lanes.vertices.materials[to] = vertices.materials[at] ?? 0;
    lanes.vertices.elevation[to] = vertices.elevation[at] ?? 0;
    lanes.vertices.tints[to] = vertices.tints[at] ?? 0;
  }
  for (let row = 0; row < shape.rows; row++) {
    for (let column = 0; column < shape.columns; column++) {
      for (const triangle of ['a', 'b'] as const)
        if (interiorTriangle(shape, row, column, triangle))
          lanes[triangle].tiled[row * shape.columns + column] = IN_SET;
    }
  }
  const image = (end: number): readonly [number, number] => {
    const { row, column } = turnedVertex(region, end);
    return regionVertex(shape, row, column);
  };
  const turned = (at: number): number => {
    const [first, second] = endsOf(region, ...regionSteps(region, at));
    const [[u0, v0], [u1, v1]] = [image(first), image(second)];
    return regionNode(shape, (u0 + u1) / 2, (v0 + v1) / 2);
  };
  const { roads, objects } = region.nodes;
  return {
    ...shape,
    names: { ...region.names, patterns: [], transitions: [] },
    ...lanes,
    nodes: {
      roads: roads.map(turned),
      roughness: { at: new Uint32Array(0), values: new Uint8Array(0) },
      objects: {
        at: objects.at.map(turned),
        type: objects.type.slice(),
        level: objects.level.slice(),
        owner: objects.owner.slice(),
      },
    },
    fish: region.fish.map((shoal) => ({ at: turned(shoal.at), count: shoal.count })),
    units: region.units.map(({ at, unit }) => ({ at: turned(at), unit })),
    families: region.families,
    outsideFamilies: region.outsideFamilies,
  };
}
