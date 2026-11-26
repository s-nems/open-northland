import {
  type ElevationField,
  halfCellToScreenX,
  halfCellToScreenY,
  type Viewport,
} from '@open-northland/render';
import { Container, Graphics } from 'pixi.js';
import { type NodeGrid, visibleNodes } from '../../layers/range.js';
import { strokeCross } from './ghost.js';

/** The ring round the object „Znajdź na mapie” shows, in screen px: white in a dark halo. Editor design
 *  values. */
const FOUND_RADIUS_PX = { x: 22, y: 12 } as const;
const FOUND_LIGHT = 0xffffff;
const FOUND_WIDTH_PX = 2.5;
const FOUND_INK = 0x14110c;
const FOUND_INK_WIDTH_PX = 5;

/** A node of the half-cell lattice. */
interface Node {
  readonly hx: number;
  readonly hy: number;
}

/**
 * What the Obiekty stage draws over every sprite besides the ghost: a red cross over each object a stroke
 * of „Gumka” has marked, and the ring round the object „Znajdź na mapie” shows. Both keep their screen
 * size at every zoom; the crosses are drawn only for the marked nodes the view shows.
 */
export interface ObjectMarks {
  readonly container: Container;
  /** Cross out the objects on `nodes`, indexes into the node lanes; none with null. */
  erasing(nodes: ReadonlySet<number> | null): void;
  /** Ring the object on node `at`; none with null. */
  found(at: Node | null): void;
  /** The view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  dispose(): void;
}

export function createObjectMarks(elevation: ElevationField, nodes: NodeGrid): ObjectMarks {
  const container = new Container();
  const crosses = new Graphics();
  const ring = new Graphics();
  container.addChild(crosses, ring);
  let marked: ReadonlySet<number> | null = null;
  let ringed: Node | null = null;
  let view: Viewport | null = null;
  let scale = 1;
  const xOf = (hx: number, hy: number): number => halfCellToScreenX(hx, hy);
  const yOf = (hx: number, hy: number): number => halfCellToScreenY(hy) - elevation.liftAtNode(hx, hy);

  const drawCrosses = (): void => {
    crosses.clear();
    const range = view === null || marked === null ? null : visibleNodes(view, elevation.maxLift, nodes);
    if (range === null || marked === null) return;
    const cross = (node: number): void => {
      const hx = node % nodes.width;
      const hy = Math.floor(node / nodes.width);
      if (hx >= range.x0 && hx <= range.x1 && hy >= range.y0 && hy <= range.y1)
        strokeCross(crosses, xOf(hx, hy), yOf(hx, hy), scale);
    };
    // The fewer of the marks and the view's nodes.
    const shown = (range.x1 - range.x0 + 1) * (range.y1 - range.y0 + 1);
    if (marked.size <= shown) {
      for (const node of marked) cross(node);
      return;
    }
    for (let hy = range.y0; hy <= range.y1; hy++)
      for (let hx = range.x0; hx <= range.x1; hx++) {
        const node = hy * nodes.width + hx;
        if (marked.has(node)) cross(node);
      }
  };
  const drawRing = (): void => {
    ring.clear();
    if (ringed === null) return;
    const x = xOf(ringed.hx, ringed.hy);
    const y = yOf(ringed.hx, ringed.hy);
    const rx = FOUND_RADIUS_PX.x / scale;
    const ry = FOUND_RADIUS_PX.y / scale;
    ring
      .ellipse(x, y, rx, ry)
      .stroke({ color: FOUND_INK, width: FOUND_INK_WIDTH_PX / scale })
      .ellipse(x, y, rx, ry)
      .stroke({ color: FOUND_LIGHT, width: FOUND_WIDTH_PX / scale });
  };
  return {
    container,
    erasing(next) {
      marked = next;
      drawCrosses();
    },
    found(at) {
      ringed = at;
      drawRing();
    },
    frame(next, nextScale) {
      view = next;
      const rescaled = nextScale !== scale;
      scale = nextScale;
      if (marked !== null) drawCrosses();
      if (rescaled) drawRing();
    },
    dispose: () => container.destroy({ children: true }),
  };
}
