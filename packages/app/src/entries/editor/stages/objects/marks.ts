import type { FishShoal } from '@open-northland/editor/model';
import {
  type ElevationField,
  halfCellToScreenX,
  halfCellToScreenY,
  type Viewport,
} from '@open-northland/render';
import { type BitmapText, Container, Graphics } from 'pixi.js';
import { AMOUNT_BESIDE_X_PX, AMOUNT_BESIDE_Y_PX, amountNumber } from '../../layers/amounts.js';
import { type NodeGrid, visibleNodes } from '../../layers/range.js';
import { FISH_TINT } from './amounts.js';
import { strokeCross } from './ghost.js';

/** The ring round the object „Znajdź na mapie” shows, in screen px: white in a dark halo. Editor design
 *  values. */
const FOUND_RADIUS_PX = { x: 22, y: 12 } as const;
const FOUND_LIGHT = 0xffffff;
const FOUND_WIDTH_PX = 2.5;
const FOUND_INK = 0x14110c;
const FOUND_INK_WIDTH_PX = 5;
/** A shoal's mark while the shoal is chosen: its node's diamond, half a cell wide and tall, in the fish
 *  tint over a dark line. Editor design values. */
const SHOAL_HALF = { x: 17, y: 9.5 } as const;
const SHOAL_FILL_ALPHA = 0.35;
const SHOAL_INK = 0x14110c;
const SHOAL_INK_WIDTH = 1.5;

/** A node of the half-cell lattice. */
interface Node {
  readonly hx: number;
  readonly hy: number;
}

/**
 * What the Obiekty stage draws over every sprite besides the ghost: a red cross over each object a stroke
 * of „Gumka” has marked, the ring round the object „Znajdź na mapie” shows, and while the shoal is chosen
 * every shoal with its fish, which the world draws only as swimming fish. They keep their screen size at
 * every zoom and are drawn only for the nodes the view shows.
 */
export interface ObjectMarks {
  readonly container: Container;
  /** Cross out the objects on `nodes`, indexes into the node lanes; none with null. */
  erasing(nodes: ReadonlySet<number> | null): void;
  /** Ring the object on node `at`; none with null. */
  found(at: Node | null): void;
  /** Mark `shoals`, each on its diamond with its fish, while the shoal is chosen; none with null. */
  shoals(list: readonly FishShoal[] | null): void;
  /** The view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  dispose(): void;
}

export function createObjectMarks(elevation: ElevationField, nodes: NodeGrid): ObjectMarks {
  const container = new Container();
  const crosses = new Graphics();
  const ring = new Graphics();
  const shoalMarks = new Graphics();
  const counts = new Container();
  container.addChild(shoalMarks, counts, crosses, ring);
  /** The counts drawn, and those kept for the next draw. */
  const spare: BitmapText[] = [];
  let shoalList: readonly FishShoal[] | null = null;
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
  /** The shoals in view, each on its diamond with its fish beside it at its screen size. */
  const drawShoals = (): void => {
    shoalMarks.clear();
    for (const count of counts.removeChildren() as BitmapText[]) spare.push(count);
    const range = view === null || shoalList === null ? null : visibleNodes(view, elevation.maxLift, nodes);
    if (range === null || shoalList === null) return;
    for (const { hx, hy, count } of shoalList) {
      if (hx < range.x0 || hx > range.x1 || hy < range.y0 || hy > range.y1) continue;
      const x = xOf(hx, hy);
      const y = yOf(hx, hy);
      shoalMarks.poly([x, y - SHOAL_HALF.y, x + SHOAL_HALF.x, y, x, y + SHOAL_HALF.y, x - SHOAL_HALF.x, y]);
      const number = spare.pop() ?? amountNumber();
      number.text = String(count);
      number.tint = FISH_TINT;
      number.scale.set(1 / scale);
      number.position.set(x + AMOUNT_BESIDE_X_PX / scale, y + AMOUNT_BESIDE_Y_PX / scale);
      counts.addChild(number);
    }
    shoalMarks
      .fill({ color: FISH_TINT, alpha: SHOAL_FILL_ALPHA })
      .stroke({ color: SHOAL_INK, width: SHOAL_INK_WIDTH });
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
    shoals(list) {
      shoalList = list;
      drawShoals();
    },
    frame(next, nextScale) {
      view = next;
      const rescaled = nextScale !== scale;
      scale = nextScale;
      if (marked !== null) drawCrosses();
      if (shoalList !== null) drawShoals();
      if (rescaled) drawRing();
    },
    dispose() {
      for (const count of spare) count.destroy();
      container.destroy({ children: true });
    },
  };
}
