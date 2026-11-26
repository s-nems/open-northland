import type { Container } from 'pixi.js';
import type { Tile } from '../../../view/picking.js';
import type { CellGrid } from './cells.js';
import { DIAMOND_CORNERS, eachDiamondEdge, nodeDiamond } from './grid.js';
import { createTwoToneLine } from './lines.js';

/** The hex under the cursor while a hex layer is on (UI.md "View layers"), in screen px: a white line
 *  over a dark one round its diamond. Editor design values. */
const HOVER_LINE = { light: 0xffffff, lightHalfPx: 0.75, inkHalfPx: 1.5 };

export interface HoverOutline {
  readonly container: Container;
  /** Outline `hex` at the line widths of `scale`; null draws nothing. */
  draw(hex: Tile | null, scale: number): void;
  dispose(): void;
}

export function createHoverOutline(cells: CellGrid): HoverOutline {
  const line = createTwoToneLine(HOVER_LINE);
  const corners = new Float32Array(2 * DIAMOND_CORNERS);
  return {
    container: line.container,
    draw(hex, scale) {
      line.clear();
      if (hex !== null) {
        nodeDiamond(hex.col, hex.row, cells, corners);
        eachDiamondEdge(corners, (x0, y0, x1, y1) => line.segment(x0, y0, x1, y1, scale));
      }
      line.commit();
    },
    dispose: () => line.dispose(),
  };
}
