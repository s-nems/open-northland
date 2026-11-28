import type { Brush, BrushShape } from '@open-northland/editor/terrain';
import { Container } from 'pixi.js';
import type { CellGrid } from '../layers/cells.js';
import { DIAMOND_CORNERS, eachDiamondEdge, nodeDiamond } from '../layers/grid.js';
import { createTwoToneLine, REFUSED_TINT } from '../layers/lines.js';
import { NODE_STEP_X, NODE_STEP_Y } from '../layers/range.js';

/** The brush's outline, in screen px: a light line 2 px wide in a dark halo, red where the brush would
 *  place nothing (UI.md "Refusal"). Editor design values. */
const BRUSH_LINE = { light: 0xfff6de, lightHalfPx: 1, inkHalfPx: 2.5 };
const REFUSED_LINE = { ...BRUSH_LINE, light: REFUSED_TINT };
/** How often the lifts round the outline are evened with their neighbours, so a cliff or the map's
 *  edge bends the line and never spikes it. An editor design value. */
const LIFT_SMOOTHING_PASSES = 3;
/** The outline runs half the way to the next vertex outside the outermost ones it holds. */
const MARGIN_CELLS = 0.5;
/** The corners a circle's outline is drawn with. */
const CIRCLE_CORNERS = 48;
/** The points along each side of a square's outline, so it follows the ground's lift. */
const SIDE_POINTS = 12;
/** The rows a cell's width spans on ground whose vertices are equally far apart. */
const ROWS_PER_CELL = 2 / Math.sqrt(3);

/** A node of the half-cell lattice an outline stands round. */
export interface OutlineCentre {
  readonly hx: number;
  readonly hy: number;
}

/** How far an outline runs from its centre, in cells, and its shape. */
export interface OutlineShape {
  readonly reach: number;
  readonly shape: BrushShape;
}

/** The outline of the vertices a stamp of `brush` covers. */
export function brushOutlineShape({ size, shape }: Brush): OutlineShape {
  return { reach: (size - 1) / 2 + MARGIN_CELLS, shape };
}

export interface BrushOutline {
  readonly container: Container;
  /** Outline `shape` round the node `at`, red where `refused`; null shows nothing. */
  show(at: OutlineCentre | null, shape: OutlineShape, refused?: boolean): void;
  /** Outline the diamond of each of `nodes`, the hexes a road covers, in place of a brush. */
  showNodes(nodes: readonly OutlineCentre[]): void;
  /** The view's scale, which the line widths follow. */
  setScale(scale: number): void;
  /** The ground was drawn again: the outline takes its lift. */
  groundDrawn(): void;
  dispose(): void;
}

/** The outline's corners round a centre as steps in cells east and rows south. */
function cornersOf({ reach, shape }: OutlineShape): readonly (readonly [number, number])[] {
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
 * The brush's outline on the ground: an ellipse or a box round the vertices or nodes a stamp covers,
 * each corner lifted as the ground lifts the vertex nearest it.
 */
export function createBrushOutline(cells: CellGrid): BrushOutline {
  const plain = createTwoToneLine(BRUSH_LINE);
  const red = createTwoToneLine(REFUSED_LINE);
  const container = new Container();
  container.addChild(plain.container, red.container);
  let line = plain;
  let cornersFor: OutlineShape | null = null;
  let corners: readonly (readonly [number, number])[] = [];
  let points = new Float32Array(0);
  let lifts = new Float32Array(0);
  let evened = new Float32Array(0);
  let shown:
    | { readonly at: OutlineCentre; readonly shape: OutlineShape }
    | { readonly nodes: readonly OutlineCentre[] }
    | null = null;
  const diamond = new Float32Array(2 * DIAMOND_CORNERS);
  let scale = 1;
  /** Writes the corners of `shape` round `at` into `points`, in world px. */
  const place = (at: OutlineCentre, shape: OutlineShape): void => {
    if (cornersFor?.reach !== shape.reach || cornersFor.shape !== shape.shape) {
      cornersFor = shape;
      corners = cornersOf(shape);
      points = new Float32Array(2 * corners.length);
      lifts = new Float32Array(corners.length);
      evened = new Float32Array(corners.length);
    }
    const count = corners.length;
    // In node steps across, an odd row of nodes half a step east; a vertex row is two node rows.
    const centre = at.hx + (at.hy & 1) / 2;
    const centreRow = at.hy / 2;
    for (const [corner, [east, south]] of corners.entries()) {
      const halves = centre + 2 * east;
      const row = Math.min(cells.height - 1, Math.max(0, Math.round(centreRow + south)));
      const column = Math.min(cells.width - 1, Math.max(0, Math.round((halves - (row & 1)) / 2)));
      points[2 * corner] = halves * NODE_STEP_X;
      points[2 * corner + 1] = (centreRow + south) * 2 * NODE_STEP_Y;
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
    plain.clear();
    red.clear();
    if (shown !== null && 'nodes' in shown) {
      for (const { hx, hy } of shown.nodes) {
        nodeDiamond(hx, hy, cells, diamond);
        eachDiamondEdge(diamond, (x0, y0, x1, y1) => line.segment(x0, y0, x1, y1, scale));
      }
    } else if (shown !== null) {
      place(shown.at, shown.shape);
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
    plain.commit();
    red.commit();
  };
  return {
    container,
    show(at, shape, refused = false) {
      shown = at === null ? null : { at, shape };
      line = refused ? red : plain;
      draw();
    },
    showNodes(nodes) {
      shown = { nodes };
      line = plain;
      draw();
    },
    setScale(next) {
      if (next === scale) return;
      scale = next;
      draw();
    },
    groundDrawn: draw,
    dispose: () => {
      plain.dispose();
      red.dispose();
      container.destroy();
    },
  };
}
