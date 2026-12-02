import type { Cell } from '@open-northland/editor/terrain';
import { Container } from 'pixi.js';
import { type CellGrid, groundPoint } from '../../layers/cells.js';
import { createTwoToneLine, type TwoToneStyle } from '../../layers/lines.js';
import { CELL_CORNERS, cellCorners } from './fix/cell-corners.js';

/** The outlines in screen px: the cell under the pointer as the brush's outline, the chosen cell in the
 *  gold of a selection. Editor design values. */
const HOVER_LINE: TwoToneStyle = { light: 0xfff6de, lightHalfPx: 1, inkHalfPx: 2.5 };
const CHOSEN_LINE: TwoToneStyle = { light: 0xffe9a8, lightHalfPx: 1.5, inkHalfPx: 3 };
const XY = 2;

/** What „Popraw pole” outlines on the map: the cell a click would choose, and the chosen one. */
export interface CellOutlineView {
  readonly hovered: Cell | null;
  readonly chosen: Cell | null;
}

export interface CellOutline {
  readonly container: Container;
  /** Outline the cells of `view`; null outlines none. */
  show(view: CellOutlineView | null): void;
  /** The view's scale, which the line widths follow. */
  setScale(scale: number): void;
  /** The ground was drawn again: the outlines take its lift. */
  groundDrawn(): void;
  dispose(): void;
}

/** The outlines of single cells on the ground, through the four corners the ground lifts. */
export function createCellOutline(cells: CellGrid): CellOutline {
  const hover = createTwoToneLine(HOVER_LINE);
  const chosen = createTwoToneLine(CHOSEN_LINE);
  const container = new Container();
  container.addChild(hover.container, chosen.container);
  const points = new Float32Array(CELL_CORNERS.length * XY);
  let shown: CellOutlineView | null = null;
  let scale = 1;
  const outline = (line: typeof hover, cell: Cell | null): void => {
    line.clear();
    if (cell !== null) {
      const corners = cellCorners(cell);
      for (const [at, corner] of CELL_CORNERS.entries()) groundPoint(corners[corner], cells, points, at * XY);
      for (let at = 0; at < CELL_CORNERS.length; at++) {
        const next = (at + 1) % CELL_CORNERS.length;
        line.segment(
          points[at * XY] ?? 0,
          points[at * XY + 1] ?? 0,
          points[next * XY] ?? 0,
          points[next * XY + 1] ?? 0,
          scale,
        );
      }
    }
    line.commit();
  };
  const draw = (): void => {
    outline(hover, shown?.hovered ?? null);
    outline(chosen, shown?.chosen ?? null);
  };
  return {
    container,
    show(view) {
      shown = view;
      draw();
    },
    setScale(next) {
      if (next === scale) return;
      scale = next;
      draw();
    },
    groundDrawn: draw,
    dispose() {
      hover.dispose();
      chosen.dispose();
      container.destroy({ children: true });
    },
  };
}
