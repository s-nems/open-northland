import { NO_SHADE_EXCEPTION } from '@open-northland/editor/model';
import { cellNode } from '@open-northland/render/data';
import { Graphics } from 'pixi.js';
import { type CellGrid, type CellRange, groundPoint } from './cells.js';

/** „Rodzaje podłoża”'s dot, in screen px at every zoom: light in a dark rim, so it reads on every
 *  ground. Editor design values. */
const DOT_PX = 3.5;
const RIM_PX = 1.5;
const DOT = 0xfff6de;
const RIM = 0x14110c;
/** A cell's middle lies half way along the diagonal from its vertex to its south-east corner. */
const SOUTH_EAST: readonly [number, number] = [1, 2];
const XY = 2;

/** The lanes that say a cell was fixed by hand: its overlays picked, or its shade set. */
export interface HandFixedLanes {
  readonly picks: Uint8Array;
  readonly shade: Uint16Array;
}

const fixedByHand = (lanes: HandFixedLanes, cell: number): boolean =>
  (lanes.picks[cell] ?? 0) !== 0 || (lanes.shade[cell] ?? NO_SHADE_EXCEPTION) !== NO_SHADE_EXCEPTION;

/** Whether any cell of the map was fixed by hand. */
export function anyFixedByHand(lanes: HandFixedLanes): boolean {
  for (let cell = 0; cell < lanes.picks.length; cell++) if (fixedByHand(lanes, cell)) return true;
  return false;
}

export interface PicksLayer {
  readonly container: Graphics;
  /** Dot the cells of `range` fixed by hand, sized for `scale`. */
  draw(range: CellRange, scale: number): void;
  dispose(): void;
}

/**
 * The dots of „Rodzaje podłoża” (UI.md "View layers"): one in the middle of every cell whose transition
 * an author picked or whose shade an author set, lifted with the ground, drawn only over the cells of
 * the range it is given.
 */
export function createPicksLayer(cells: CellGrid, lanes: HandFixedLanes): PicksLayer {
  const graphics = new Graphics();
  const corners = new Float32Array(2 * XY);
  return {
    container: graphics,
    draw({ c0, c1, r0, r1 }, scale) {
      graphics.clear();
      const radius = DOT_PX / scale;
      for (let row = r0; row <= r1; row++) {
        for (let column = c0; column <= c1; column++) {
          if (!fixedByHand(lanes, row * cells.width + column)) continue;
          const [hx, hy] = cellNode(column, row);
          groundPoint([hx, hy], cells, corners, 0);
          groundPoint([hx + SOUTH_EAST[0], hy + SOUTH_EAST[1]], cells, corners, XY);
          graphics.circle(
            ((corners[0] ?? 0) + (corners[XY] ?? 0)) / 2,
            ((corners[1] ?? 0) + (corners[XY + 1] ?? 0)) / 2,
            radius,
          );
        }
      }
      graphics.fill(DOT).stroke({ color: RIM, width: RIM_PX / scale });
    },
    dispose: () => graphics.destroy(),
  };
}
