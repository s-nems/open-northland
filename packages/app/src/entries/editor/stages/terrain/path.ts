/** A vertex of the map's cell grid. */
export interface Vertex {
  readonly column: number;
  readonly row: number;
}

/** A drag stamps once per this share of the brush's width it travels, and at least every vertex, so
 *  a fast drag leaves an even line. An editor design value. */
const STAMPS_PER_WIDTH = 4;

/** How many vertices a brush of `size` cells travels between two stamps of a drag. */
export function stampSpacing(size: number): number {
  return Math.max(1, Math.floor(size / STAMPS_PER_WIDTH));
}

/** A vertex's place along its row in half cells: an odd row lies half a cell east. */
const halves = ({ column, row }: Vertex): number => 2 * column + (row & 1);

/**
 * The vertices a drag stamps on its way from the last stamped vertex `from` to `to`: one every
 * `spacing` vertices along the straight line, `from` left out. The way's end is among them only where
 * a stamp falls on it, so the caller keeps the last one as the next `from`.
 */
export function stampsAlong(from: Vertex, to: Vertex, spacing: number): Vertex[] {
  const steps = Math.max(Math.abs(to.row - from.row), Math.ceil(Math.abs(halves(to) - halves(from)) / 2));
  const stamps: Vertex[] = [];
  for (let step = spacing; step <= steps; step += spacing) {
    const row = Math.round(from.row + ((to.row - from.row) * step) / steps);
    const along = halves(from) + ((halves(to) - halves(from)) * step) / steps;
    stamps.push({ column: Math.round((along - (row & 1)) / 2), row });
  }
  return stamps;
}

/** The vertex nearest the half-cell node `(hx, hy)` on a map of `width x height` cells. */
export function vertexOfNode(hx: number, hy: number, width: number, height: number): Vertex {
  const row = Math.min(height - 1, Math.max(0, Math.round(hy / 2)));
  const column = Math.min(width - 1, Math.max(0, Math.round((hx - (row & 1)) / 2)));
  return { column, row };
}
