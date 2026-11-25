import { WashMesh } from '@open-northland/render';
import type { NodeFactsAnswer } from '@open-northland/sim';
import { Container } from 'pixi.js';
import { TAKEN_RIM } from './catalogue.js';
import type { CellGrid } from './cells.js';
import { DIAMOND_CORNERS, eachDiamondEdge, nodeDiamond } from './grid.js';
import { hexTakeOf } from './hexes.js';
import { dashedLineQuads, lineQuad } from './lines.js';
import type { NodeRange } from './range.js';

/** „Zajęte hexy” (UI.md "View layers") in screen px: an outline inset into the hex, a dark line under a
 *  pale one, solid over a faint dark fill on a hex an object's walk body blocks and dashed on a hex an
 *  object keeps free or stands on. Editor design values. */
const INSET_PX = 1.5;
const INK_HALF_PX = 1.75;
const RIM_HALF_PX = 0.75;
const DASH_PX = 4;
const GAP_PX = 3;
const INK = 0x14110c;
const FILL_ALPHA = 0.35;

/** An outline's corners as {@link nodeDiamond} writes them, pulled `inset` world px towards the centre. */
function insetDiamond(corners: Float32Array, inset: number): void {
  let cx = 0;
  let cy = 0;
  for (let corner = 0; corner < DIAMOND_CORNERS; corner++) {
    cx += (corners[2 * corner] ?? 0) / DIAMOND_CORNERS;
    cy += (corners[2 * corner + 1] ?? 0) / DIAMOND_CORNERS;
  }
  for (let corner = 0; corner < DIAMOND_CORNERS; corner++) {
    const dx = (corners[2 * corner] ?? 0) - cx;
    const dy = (corners[2 * corner + 1] ?? 0) - cy;
    const keep = Math.max(0, 1 - inset / Math.max(Math.hypot(dx, dy), inset));
    corners[2 * corner] = cx + dx * keep;
    corners[2 * corner + 1] = cy + dy * keep;
  }
}

/** „Zajęte hexy”: the outline of every hex of the range an object takes, at the line widths of `scale`. */
export interface OccupiedLayer {
  readonly container: Container;
  draw(range: NodeRange, scale: number): void;
  dispose(): void;
}

export function createOccupiedLayer(cells: CellGrid, hexes: NodeFactsAnswer): OccupiedLayer {
  const fill = new WashMesh();
  const ink = new WashMesh();
  const rim = new WashMesh();
  fill.host.tint = INK;
  fill.host.alpha = FILL_ALPHA;
  ink.host.tint = INK;
  rim.host.tint = TAKEN_RIM;
  const container = new Container();
  container.addChild(fill.host, ink.host, rim.host);
  const corners = new Float32Array(2 * DIAMOND_CORNERS);
  return {
    container,
    draw(range, scale) {
      for (const mesh of [fill, ink, rim]) mesh.shape.clear();
      const px = 1 / scale;
      for (let hy = range.y0; hy <= range.y1; hy++) {
        for (let hx = range.x0; hx <= range.x1; hx++) {
          const take = hexTakeOf(hexes.facts[hy * hexes.width + hx] ?? 0);
          if (take === null) continue;
          const blocks = take === 'blocks';
          nodeDiamond(hx, hy, cells, corners);
          insetDiamond(corners, INSET_PX * px);
          if (blocks) {
            fill.shape.quad(
              corners[0] ?? 0,
              corners[1] ?? 0,
              corners[2] ?? 0,
              corners[3] ?? 0,
              corners[4] ?? 0,
              corners[5] ?? 0,
              corners[6] ?? 0,
              corners[7] ?? 0,
            );
          }
          for (const [mesh, half] of [
            [ink, INK_HALF_PX * px],
            [rim, RIM_HALF_PX * px],
          ] as const) {
            eachDiamondEdge(corners, (x0, y0, x1, y1) => {
              if (blocks) lineQuad(mesh, x0, y0, x1, y1, half);
              else dashedLineQuads(mesh, x0, y0, x1, y1, half, DASH_PX * px, GAP_PX * px);
            });
          }
        }
      }
      for (const mesh of [fill, ink, rim]) mesh.commit();
    },
    dispose() {
      for (const mesh of [fill, ink, rim]) mesh.destroy();
      container.destroy({ children: true });
    },
  };
}
