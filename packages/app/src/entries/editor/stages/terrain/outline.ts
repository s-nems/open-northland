import type { Brush } from '@open-northland/editor/terrain';
import type { Container } from 'pixi.js';
import type { CellGrid } from '../../layers/cells.js';
import { createTwoToneLine } from '../../layers/lines.js';
import { NODE_STEP_X, NODE_STEP_Y } from '../../layers/range.js';
import type { Vertex } from './path.js';

/** The brush's outline, in screen px: a light line 2 px wide in a dark halo. Editor design values. */
const BRUSH_LINE = { light: 0xfff6de, lightHalfPx: 1, inkHalfPx: 2.5 };
/** How often the lifts round the outline are evened with their neighbours, so a cliff or the map's
 *  edge bends the line and never spikes it. An editor design value. */
const LIFT_SMOOTHING_PASSES = 3;
/** The outline runs this far outside the outermost vertices, in cells: half the way to the next. */
const MARGIN_CELLS = 0.5;
/** The corners a circle's outline is drawn with. */
const CIRCLE_CORNERS = 48;
/** The points along each side of a square's outline, so it follows the ground's lift. */
const SIDE_POINTS = 12;
/** The rows a cell's width spans on ground whose vertices are equally far apart. */
const ROWS_PER_CELL = 2 / Math.sqrt(3);

export interface BrushOutline {
  readonly container: Container;
  /** Outline `brush` round the vertex `at`; null shows nothing. */
  show(at: Vertex | null, brush: Brush): void;
  /** The view's scale, which the line widths follow. */
  setScale(scale: number): void;
  /** The ground was drawn again: the outline takes its lift. */
  groundDrawn(): void;
  dispose(): void;
}

/** The outline's corners round a centre as steps in cells east and rows south. */
function cornersOf({ size, shape }: Brush): readonly (readonly [number, number])[] {
  const reach = (size - 1) / 2 + MARGIN_CELLS;
  if (shape === 'circle') {
    return Array.from({ length: CIRCLE_CORNERS }, (_, corner) => {
      const angle = (corner / CIRCLE_CORNERS) * 2 * Math.PI;
      return [reach * Math.cos(angle), reach * ROWS_PER_CELL * Math.sin(angle)] as const;
    });
  }
  const sides: readonly (readonly [number, number, number, number])[] = [
    [-reach, -reach, reach, -reach],
    [reach, -reach, reach, reach],
    [reach, reach, -reach, reach],
    [-reach, reach, -reach, -reach],
  ];
  return sides.flatMap(([x0, y0, x1, y1]) =>
    Array.from({ length: SIDE_POINTS }, (_, point) => {
      const along = point / SIDE_POINTS;
      return [x0 + (x1 - x0) * along, y0 + (y1 - y0) * along] as const;
    }),
  );
}

/**
 * The brush's outline on the ground: an ellipse or a box round the vertices a stamp covers, each
 * corner lifted as the ground lifts the vertex nearest it.
 */
export function createBrushOutline(cells: CellGrid): BrushOutline {
  const line = createTwoToneLine(BRUSH_LINE);
  let cornersFor: Brush | null = null;
  let corners: readonly (readonly [number, number])[] = [];
  let points = new Float32Array(0);
  let lifts = new Float32Array(0);
  let evened = new Float32Array(0);
  let shown: { readonly at: Vertex; readonly brush: Brush } | null = null;
  let scale = 1;
  /** Writes the corners of `brush` round `at` into `points`, in world px. */
  const place = (at: Vertex, brush: Brush): void => {
    if (cornersFor?.size !== brush.size || cornersFor.shape !== brush.shape) {
      cornersFor = brush;
      corners = cornersOf(brush);
      points = new Float32Array(2 * corners.length);
      lifts = new Float32Array(corners.length);
      evened = new Float32Array(corners.length);
    }
    const count = corners.length;
    const centre = 2 * at.column + (at.row & 1);
    for (const [corner, [east, south]] of corners.entries()) {
      const halves = centre + 2 * east;
      const row = Math.min(cells.height - 1, Math.max(0, Math.round(at.row + south)));
      const column = Math.min(cells.width - 1, Math.max(0, Math.round((halves - (row & 1)) / 2)));
      points[2 * corner] = halves * NODE_STEP_X;
      points[2 * corner + 1] = (at.row + south) * 2 * NODE_STEP_Y;
      lifts[corner] = cells.liftAt(column, row);
    }
    for (let pass = 0; pass < LIFT_SMOOTHING_PASSES; pass++) {
      for (let corner = 0; corner < count; corner++) {
        const before = lifts[(corner + count - 1) % count] ?? 0;
        const after = lifts[(corner + 1) % count] ?? 0;
        evened[corner] = (before + 2 * (lifts[corner] ?? 0) + after) / 4;
      }
      [lifts, evened] = [evened, lifts];
    }
    for (let corner = 0; corner < count; corner++)
      points[2 * corner + 1] = (points[2 * corner + 1] ?? 0) - (lifts[corner] ?? 0);
  };
  const draw = (): void => {
    line.clear();
    if (shown !== null) {
      place(shown.at, shown.brush);
      for (let corner = 0; corner < corners.length; corner++) {
        const next = (corner + 1) % corners.length;
        line.segment(
          points[2 * corner] ?? 0,
          points[2 * corner + 1] ?? 0,
          points[2 * next] ?? 0,
          points[2 * next + 1] ?? 0,
          scale,
        );
      }
    }
    line.commit();
  };
  return {
    container: line.container,
    show(at, brush) {
      shown = at === null ? null : { at, brush };
      draw();
    },
    setScale(next) {
      if (next === scale) return;
      scale = next;
      draw();
    },
    groundDrawn: draw,
    dispose: () => line.dispose(),
  };
}
