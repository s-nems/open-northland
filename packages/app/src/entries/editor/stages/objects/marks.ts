import type { FishShoal } from '@open-northland/editor/model';
import {
  type ElevationField,
  halfCellToScreenX,
  halfCellToScreenY,
  type Viewport,
} from '@open-northland/render';
import { type BitmapText, Container, Graphics, Sprite, type Texture } from 'pixi.js';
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
/** The ring round the unit „Zaznacz” selected, in screen px: gold in a dark halo, wider than a found
 *  object's, so a found and a selected unit read apart. Editor design values. */
const SELECTED_RADIUS_PX = { x: 30, y: 16 } as const;
const SELECTED_LIGHT = 0xf3c55a;
/** A shoal's mark while the shoal is chosen: its node's diamond, half a cell wide and tall, in the fish
 *  tint over a dark line. Editor design values. */
const SHOAL_HALF = { x: 17, y: 9.5 } as const;
const SHOAL_FILL_ALPHA = 0.35;
const SHOAL_INK = 0x14110c;
const SHOAL_INK_WIDTH = 1.5;

/** The ghosts of what a stroke of „Rozsiej” has sown, as the game's ghosts look; a thing without its
 *  picture yet shows its node's diamond. Editor design values. */
const SOWN_ALPHA = 0.6;
const SOWN_MARK_ALPHA = 0.45;

/** A thing a stroke has sown so far: its node, and its picture with the frame's offset from the node, or
 *  null for one shown as its node's diamond in `tint`. */
export interface SownMark {
  readonly hx: number;
  readonly hy: number;
  readonly picture: { readonly texture: Texture; readonly offsetX: number; readonly offsetY: number } | null;
  readonly tint: number;
}

/** A node of the half-cell lattice. */
interface Node {
  readonly hx: number;
  readonly hy: number;
}

/**
 * What the Obiekty stage draws over every sprite besides the ghost: a red cross over each object a stroke
 * of „Gumka” has marked, the ring round the object „Znajdź na mapie” shows and the one round the unit
 * „Zaznacz” selected, while the shoal is chosen
 * every shoal with its fish, which the world draws only as swimming fish, and the ghosts of what a stroke
 * of „Rozsiej” sows. The marks keep their screen size at every zoom; all are drawn only for the nodes the
 * view shows.
 */
export interface ObjectMarks {
  readonly container: Container;
  /** Cross out the objects on `nodes`, indexes into the node lanes; none with null. */
  erasing(nodes: ReadonlySet<number> | null): void;
  /** Ring the object on node `at`; none with null. */
  found(at: Node | null): void;
  /** Ring the unit „Zaznacz” selected, on node `at`; none with null. */
  selected(at: Node | null): void;
  /** Mark `shoals`, each on its diamond with its fish, while the shoal is chosen; none with null. */
  shoals(list: readonly FishShoal[] | null): void;
  /** Show the ghosts of what a stroke of „Rozsiej” has sown so far; none with null. */
  sowing(things: readonly SownMark[] | null): void;
  /** Add the ghosts of what a stamp sowed, drawing those in view and leaving the others drawn. */
  sown(added: readonly SownMark[]): void;
  /** The view moved: `view` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(view: Viewport, scale: number): void;
  dispose(): void;
}

export function createObjectMarks(elevation: ElevationField, nodes: NodeGrid): ObjectMarks {
  const container = new Container();
  const crosses = new Graphics();
  const ring = new Graphics();
  const selection = new Graphics();
  const shoalMarks = new Graphics();
  const counts = new Container();
  const sown = new Container();
  sown.sortableChildren = true;
  const sownMarks = new Graphics();
  container.addChild(shoalMarks, counts, sown, sownMarks, crosses, selection, ring);
  /** The sprites of the ghosts drawn, and those kept for the next draw. */
  const spareSprites: Sprite[] = [];
  let sowing: SownMark[] | null = null;
  /** The counts drawn, and those kept for the next draw. */
  const spare: BitmapText[] = [];
  let shoalList: readonly FishShoal[] | null = null;
  let marked: ReadonlySet<number> | null = null;
  let ringed: Node | null = null;
  let chosen: Node | null = null;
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
  /** Draw the ghosts of `things` that the view shows, each sprite before the ones higher up the screen. */
  const drawGhosts = (things: readonly SownMark[]): void => {
    const range = view === null ? null : visibleNodes(view, elevation.maxLift, nodes);
    if (range === null) return;
    for (const { hx, hy, picture, tint } of things) {
      if (hx < range.x0 || hx > range.x1 || hy < range.y0 || hy > range.y1) continue;
      const x = xOf(hx, hy);
      const y = yOf(hx, hy);
      if (picture === null) {
        sownMarks
          .poly([x, y - SHOAL_HALF.y, x + SHOAL_HALF.x, y, x, y + SHOAL_HALF.y, x - SHOAL_HALF.x, y])
          .fill({ color: tint, alpha: SOWN_MARK_ALPHA })
          .stroke({ color: SHOAL_INK, width: SHOAL_INK_WIDTH });
        continue;
      }
      const ghost = spareSprites.pop() ?? new Sprite();
      ghost.texture = picture.texture;
      ghost.alpha = SOWN_ALPHA;
      ghost.position.set(x + picture.offsetX, y + picture.offsetY);
      ghost.zIndex = y;
      sown.addChild(ghost);
    }
  };
  /** The ghosts of every sown thing in view, drawn afresh. */
  const drawSown = (): void => {
    for (const ghost of sown.removeChildren() as Sprite[]) spareSprites.push(ghost);
    sownMarks.clear();
    if (sowing !== null) drawGhosts(sowing);
  };
  /** Ring node `at` on `graphics` at its screen size, `radius` across in `light` over the dark halo. */
  const strokeRing = (
    graphics: Graphics,
    at: Node | null,
    radius: { readonly x: number; readonly y: number },
    light: number,
  ): void => {
    graphics.clear();
    if (at === null) return;
    const x = xOf(at.hx, at.hy);
    const y = yOf(at.hx, at.hy);
    const rx = radius.x / scale;
    const ry = radius.y / scale;
    graphics
      .ellipse(x, y, rx, ry)
      .stroke({ color: FOUND_INK, width: FOUND_INK_WIDTH_PX / scale })
      .ellipse(x, y, rx, ry)
      .stroke({ color: light, width: FOUND_WIDTH_PX / scale });
  };
  const drawRing = (): void => strokeRing(ring, ringed, FOUND_RADIUS_PX, FOUND_LIGHT);
  const drawSelection = (): void => strokeRing(selection, chosen, SELECTED_RADIUS_PX, SELECTED_LIGHT);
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
    selected(at) {
      chosen = at;
      drawSelection();
    },
    shoals(list) {
      shoalList = list;
      drawShoals();
    },
    sowing(things) {
      sowing = things === null ? null : [...things];
      drawSown();
    },
    sown(added) {
      sowing ??= [];
      sowing.push(...added);
      drawGhosts(added);
    },
    frame(next, nextScale) {
      view = next;
      const rescaled = nextScale !== scale;
      scale = nextScale;
      if (marked !== null) drawCrosses();
      if (shoalList !== null) drawShoals();
      if (sowing !== null) drawSown();
      if (rescaled) {
        drawRing();
        drawSelection();
      }
    },
    dispose() {
      for (const count of spare) count.destroy();
      for (const ghost of spareSprites) ghost.destroy();
      container.destroy({ children: true });
    },
  };
}
