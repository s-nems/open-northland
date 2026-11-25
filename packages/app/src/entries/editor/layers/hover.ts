import { WashMesh } from '@open-northland/render';
import { Container } from 'pixi.js';
import type { Tile } from '../../../view/picking.js';
import type { CellGrid } from './cells.js';
import { DIAMOND_CORNERS, eachDiamondEdge, nodeDiamond } from './grid.js';
import { lineQuad } from './lines.js';

/** The hex under the cursor while a hex layer is on (UI.md "View layers"), in screen px: a white line
 *  over a dark one round its diamond. Editor design values. */
const INK = 0x14110c;
const LIGHT = 0xffffff;
const INK_HALF_PX = 1.5;
const LIGHT_HALF_PX = 0.75;

export interface HoverOutline {
  readonly container: Container;
  /** Outline `hex` at the line widths of `scale`; null draws nothing. */
  draw(hex: Tile | null, scale: number): void;
  dispose(): void;
}

export function createHoverOutline(cells: CellGrid): HoverOutline {
  const ink = new WashMesh();
  const light = new WashMesh();
  ink.host.tint = INK;
  light.host.tint = LIGHT;
  const container = new Container();
  container.addChild(ink.host, light.host);
  const corners = new Float32Array(2 * DIAMOND_CORNERS);
  return {
    container,
    draw(hex, scale) {
      ink.shape.clear();
      light.shape.clear();
      if (hex !== null) {
        nodeDiamond(hex.col, hex.row, cells, corners);
        eachDiamondEdge(corners, (x0, y0, x1, y1) => {
          lineQuad(ink, x0, y0, x1, y1, INK_HALF_PX / scale);
          lineQuad(light, x0, y0, x1, y1, LIGHT_HALF_PX / scale);
        });
      }
      ink.commit();
      light.commit();
    },
    dispose() {
      ink.destroy();
      light.destroy();
      container.destroy({ children: true });
    },
  };
}
