/**
 * The two triangles of a cell on the staggered grid, as the renderer tessellates them: A joins the
 * cell's own vertex to the south-east and south-west ones, B to the east and south-east ones. An odd
 * row sits half a cell east, so its south-east vertex is one column further.
 *
 * A triangle takes the lowest-priority material among its corners. Observation on the content maps,
 * not the original's rule: read off the vertex lane this way, 99.68% of the triangles get back the
 * material of the pattern they store. A corner off the map does not count, an editor design value.
 */

/**
 * The rank of triangle A of the cell `(column, row)`: the largest of `ranks` over the materials that
 * `materials`, a `width x height` vertex lane, holds at its corners on the map.
 */
export function triangleRankA(
  materials: ArrayLike<number>,
  ranks: ArrayLike<number>,
  width: number,
  height: number,
  column: number,
  row: number,
): number {
  let rank = ranks[materials[row * width + column] ?? 0] ?? 0;
  if (row + 1 >= height) return rank;
  const below = (row + 1) * width;
  const southEast = column + (row & 1);
  if (southEast < width) rank = Math.max(rank, ranks[materials[below + southEast] ?? 0] ?? 0);
  if (southEast >= 1) rank = Math.max(rank, ranks[materials[below + southEast - 1] ?? 0] ?? 0);
  return rank;
}

/** The rank of triangle B of the cell `(column, row)`, as {@link triangleRankA} gives A's. */
export function triangleRankB(
  materials: ArrayLike<number>,
  ranks: ArrayLike<number>,
  width: number,
  height: number,
  column: number,
  row: number,
): number {
  const at = row * width + column;
  let rank = ranks[materials[at] ?? 0] ?? 0;
  if (column + 1 < width) rank = Math.max(rank, ranks[materials[at + 1] ?? 0] ?? 0);
  const southEast = column + (row & 1);
  if (row + 1 < height && southEast < width)
    rank = Math.max(rank, ranks[materials[(row + 1) * width + southEast] ?? 0] ?? 0);
  return rank;
}

/**
 * The six vertices beside a vertex, as a column and row step from it: east and west in its own row,
 * then south-east, south-west, north-east and north-west, whose column also takes the half-cell shift
 * of an odd row ({@link vertexNeighbour}).
 */
export const VERTEX_NEIGHBOURS: readonly (readonly [columns: number, rows: number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [-1, 1],
  [0, -1],
  [-1, -1],
];

/**
 * The cell index of the vertex one `step` of {@link VERTEX_NEIGHBOURS} from the vertex
 * `(column, row)` of a `width x height` grid, or -1 where it lies off the map.
 */
export function vertexNeighbour(
  width: number,
  height: number,
  column: number,
  row: number,
  [columns, rows]: readonly [columns: number, rows: number],
): number {
  const x = column + columns + (rows === 0 ? 0 : row & 1);
  const y = row + rows;
  return x < 0 || y < 0 || x >= width || y >= height ? -1 : y * width + x;
}
