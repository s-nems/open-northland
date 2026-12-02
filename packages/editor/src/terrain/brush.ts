import type { CellBox } from '@open-northland/render/data';

/**
 * The brush's width in cells. A brush sits on one vertex, so a width is odd.
 * Editor design values.
 */
export const BRUSH_SIZE = { least: 1, most: 25, step: 2, initial: 3 } as const;

/** A brush `size` one step larger (1) or smaller (-1), inside {@link BRUSH_SIZE}'s range. */
export function steppedBrushSize(size: number, direction: 1 | -1): number {
  return Math.min(BRUSH_SIZE.most, Math.max(BRUSH_SIZE.least, size + direction * BRUSH_SIZE.step));
}

export type BrushShape = 'circle' | 'square';

export interface Brush {
  /** The width in cells, one of {@link BRUSH_SIZE}'s steps. */
  readonly size: number;
  readonly shape: BrushShape;
}

/** The vertices one stamp of a brush covers on a map, the centre's first. */
export interface BrushStamp {
  /** The covered vertices as indexes into the cell lanes. */
  readonly cells: Uint32Array;
  /** How far each covered vertex lies from the centre, in cells. */
  readonly distances: Float32Array;
  /** The brush's radius in cells: half its width, less the centre vertex. */
  readonly radius: number;
  readonly box: CellBox;
}

/** A brush laid out over the vertices of a map. */
interface BrushFootprint {
  readonly radius: number;
  /**
   * The stamp centred on the vertex of the cell `(column, row)`, which lies on the map, less the
   * vertices off the map. Its arrays are written again by the next stamp.
   */
  stamp(column: number, row: number): BrushStamp;
}

/** A covered vertex as steps from the centre: columns, rows, and the distance in cells. */
interface Reach {
  readonly columns: Int16Array;
  readonly rows: Int16Array;
  readonly distances: Float32Array;
}

/** A row of vertices lies this far from the next, in cells squared times four: the vertices form
 *  triangles of equal sides, so a row step is half the square root of three. */
const ROW_STEP_SQUARED_X4 = 3;

/**
 * The vertices `brush` covers around a centre in a row of `parity` (0 even, 1 odd). Distances count
 * in half cells along a row, where an odd row lies one further east. „Koło” covers a vertex within
 * the radius on ground whose vertices are equally far apart, so its six neighbours lie one cell
 * away; „Kwadrat” covers as many rows as columns, and measures by the farther of the two.
 */
function reachOf({ size, shape }: Brush, parity: number): Reach {
  const span = size - 1;
  // The centre goes first, so a tool reads it without a search.
  const columns = [0];
  const rows = [0];
  const distances = [0];
  const most = Math.ceil(span / 2) + 1;
  for (let row = -most; row <= most; row++) {
    const shift = (row & 1) === 0 ? 0 : 1 - 2 * parity;
    for (let column = -most; column <= most; column++) {
      if (row === 0 && column === 0) continue;
      const halves = 2 * column + shift;
      let distance: number;
      if (shape === 'circle') {
        const squared = halves * halves + ROW_STEP_SQUARED_X4 * row * row;
        if (squared > span * span) continue;
        distance = Math.sqrt(squared) / 2;
      } else {
        if (Math.abs(halves) > span || 2 * Math.abs(row) > span) continue;
        distance = Math.max(Math.abs(halves) / 2, Math.abs(row));
      }
      columns.push(column);
      rows.push(row);
      distances.push(distance);
    }
  }
  return {
    columns: Int16Array.from(columns),
    rows: Int16Array.from(rows),
    distances: Float32Array.from(distances),
  };
}

/** `brush` over a map of `width x height` cells. */
export function brushFootprint(brush: Brush, width: number, height: number): BrushFootprint {
  const reach = [reachOf(brush, 0), reachOf(brush, 1)] as const;
  const most = Math.max(reach[0].columns.length, reach[1].columns.length);
  const cells = new Uint32Array(most);
  const distances = new Float32Array(most);
  const radius = (brush.size - 1) / 2;
  return {
    radius,
    stamp(column, row) {
      const around = reach[row & 1] ?? reach[0];
      let count = 0;
      let minCol = column;
      let maxCol = column;
      let minRow = row;
      let maxRow = row;
      for (let i = 0; i < around.columns.length; i++) {
        const x = column + (around.columns[i] ?? 0);
        const y = row + (around.rows[i] ?? 0);
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        cells[count] = y * width + x;
        distances[count] = around.distances[i] ?? 0;
        count++;
        if (x < minCol) minCol = x;
        if (x > maxCol) maxCol = x;
        if (y < minRow) minRow = y;
        if (y > maxRow) maxRow = y;
      }
      return {
        cells: cells.subarray(0, count),
        distances: distances.subarray(0, count),
        radius,
        box: { minCol, maxCol, minRow, maxRow },
      };
    },
  };
}
